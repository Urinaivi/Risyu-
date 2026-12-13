import { query } from "../db";
import { ApiError } from "../errors";
import { notifyAdmins, notifyUsers } from "../push/service";
import type { AuthUser } from "../auth/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LETTER_TYPES = ["error", "request", "other"] as const;
export type LetterType = (typeof LETTER_TYPES)[number];

export type Letter = {
  id: string; type: LetterType; title: string; senderId: string; senderName: string; mine: boolean;
  createdAt: string; readAt: string | null; resolvedAt: string | null; resolvedByName: string | null;
  hidden: boolean; editedAt: string | null; body?: string; edits?: LetterEdit[];
};
export type LetterEdit = { type: LetterType; title: string; body: string; editedAt: string };
type Row = {
  id: string; type: LetterType; title: string; body: string; sender_id: string; sender_name: string; created_at: Date;
  read_at: Date | null; resolved_at: Date | null; resolved_by_name: string | null; hidden_at: Date | null;
  edited_at: Date | null;
};
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const toLetter = (r: Row, me: string, withBody: boolean): Letter => ({
  id: r.id, type: r.type, title: r.title, senderId: r.sender_id, senderName: r.sender_name, mine: r.sender_id === me,
  createdAt: r.created_at.toISOString(), readAt: iso(r.read_at), resolvedAt: iso(r.resolved_at),
  resolvedByName: r.resolved_by_name, hidden: r.hidden_at !== null, editedAt: iso(r.edited_at), ...(withBody ? { body: r.body } : {}),
});
const SELECT = `select l.id, l.type, l.title, l.body, l.sender_id, s.nickname as sender_name, l.created_at, l.read_at,
       l.resolved_at, rb.nickname as resolved_by_name, l.hidden_at, l.edited_at
  from public.letters l join public.users s on s.id = l.sender_id left join public.users rb on rb.id = l.resolved_by`;

/** 見てよいお便りの条件。管理者はすべて、彼氏は自分が送った分で、管理者が非表示にしたものを除く */
const visible = (user: AuthUser) =>
  user.role === "admin" ? "($1::uuid is not null)" : "(l.sender_id = $1 and l.hidden_at is null)";

export type LetterView = "open" | "resolved" | "hidden";

export async function listLetters(user: AuthUser, view: LetterView) {
  const cond =
    user.role === "admin"
      ? { open: "l.hidden_at is null and l.resolved_at is null", resolved: "l.hidden_at is null and l.resolved_at is not null", hidden: "l.hidden_at is not null" }[view]
      : "true"; // 彼氏は、自分が送った（非表示でない）すべてを一覧で見る
  const rows = await query<Row>(
    `${SELECT} where ${visible(user)} and ${cond} order by l.created_at desc limit 200`,
    [user.id],
  );
  return rows.map((r) => toLetter(r, user.id, false));
}

export async function letterCounts(user: AuthUser): Promise<{ unread: number; unseenResolutions: number }> {
  const rows = await query<{ unread: number; unseen: number }>(
    `select count(*) filter (where l.read_at is null and l.hidden_at is null and $2::boolean)::int as unread,
            count(*) filter (where l.sender_id = $1 and l.resolved_at is not null and l.resolution_seen_at is null
                              and l.hidden_at is null)::int as unseen
       from public.letters l`,
    [user.id, user.role === "admin"],
  );
  return { unread: rows[0].unread, unseenResolutions: rows[0].unseen };
}

/** 見る権限のないお便りは「存在しない」ものとして扱う（404） */
export async function getLetter(user: AuthUser, id: string): Promise<Letter> {
  if (!UUID.test(id)) throw new ApiError("not_found", "お便りが見つかりません");
  const rows = await query<Row>(`${SELECT} where l.id = $2 and ${visible(user)}`, [user.id, id]);
  if (!rows[0]) throw new ApiError("not_found", "お便りが見つかりません");
  const letter = toLetter(rows[0], user.id, true);
  if (rows[0].edited_at) {
    const edits = await query<{ old_type: LetterType; old_title: string; old_body: string; edited_at: Date }>(
      `select old_type, old_title, old_body, edited_at from public.letter_edits where letter_id = $1 order by edited_at desc, id`,
      [id],
    );
    // 履歴は「直す前の内容」。新しい順に並べる
    letter.edits = edits.map((e) => ({ type: e.old_type, title: e.old_title, body: e.old_body, editedAt: e.edited_at.toISOString() }));
  }
  return letter;
}

export async function createLetter(user: AuthUser, i: { type: LetterType; title: string; body: string }): Promise<Letter> {
  const rows = await query<{ id: string }>(
    `insert into public.letters (sender_id, type, title, body) values ($1, $2, $3, $4) returning id`,
    [user.id, i.type, i.title, i.body],
  );
  if (user.role !== "admin")
    await notifyAdmins(user.id, "letters", { title: "Risyu+", body: "お便りが届きました💌", url: `/letters/${rows[0].id}`, tag: "letter" });
  return getLetter(user, rows[0].id);
}

/** 送った人だけが、解決前のお便りを直せる。直す前の内容は履歴としてDBに残る（トリガーが記録する） */
export async function editLetter(
  user: AuthUser, id: string, i: { type: LetterType; title: string; body: string },
): Promise<Letter> {
  const cur = await getLetter(user, id); // 見られないものは404
  if (cur.senderId !== user.id) throw new ApiError("forbidden", "自分が送ったお便りだけ編集できます");
  if (cur.resolvedAt) throw new ApiError("conflict", "解決済みのお便りは編集できません");
  if (cur.type === i.type && cur.title === i.title && cur.body === i.body)
    throw new ApiError("bad_request", "変更された内容がありません");
  let rows;
  try {
    rows = await query(
      // 管理者に、もう一度確認してもらうため「確認済み」は外す（自分が管理者のときは外さない）
      `update public.letters set type = $2, title = $3, body = $4,
              read_at = case when $5::boolean then read_at else null end
        where id = $1 and resolved_at is null returning id`,
      [id, i.type, i.title, i.body, user.role === "admin"],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23000") throw new ApiError("conflict", "解決済みのお便りは編集できません");
    throw err;
  }
  if (rows.length === 0) throw new ApiError("conflict", "解決済みのお便りは編集できません");
  if (user.role !== "admin")
    await notifyAdmins(user.id, "letters", { title: "Risyu+", body: "お便りが修正されました✏️", url: `/letters/${id}`, tag: "letter" });
  return getLetter(user, id);
}

function assertAdmin(user: AuthUser): void {
  if (user.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
}

export async function markRead(user: AuthUser, id: string): Promise<Letter> {
  await getLetter(user, id); // 見られないものは404
  assertAdmin(user);
  await query(`update public.letters set read_at = now() where id = $1 and read_at is null`, [id]);
  return getLetter(user, id);
}

export async function resolveLetter(user: AuthUser, id: string): Promise<Letter> {
  const l = await getLetter(user, id);
  assertAdmin(user);
  // 自分が送ったお便りの解決は、通知しない（すでに確認済みとして扱う）
  await query(
    `update public.letters set resolved_at = now(), resolved_by = $2,
            resolution_seen_at = case when sender_id = $2 then now() else null end,
            read_at = coalesce(read_at, now())
      where id = $1 and resolved_at is null`,
    [id, user.id],
  );
  if (l.senderId !== user.id && !l.resolvedAt)
    await notifyUsers([l.senderId], "letters", { title: "Risyu+", body: "お便りが解決しました🎉", url: `/letters/${id}`, tag: "letter-resolved" });
  return getLetter(user, id);
}

/** 解決を取り消す。通知（未確認の解決）も消える */
export async function unresolveLetter(user: AuthUser, id: string): Promise<Letter> {
  await getLetter(user, id);
  assertAdmin(user);
  await query(
    `update public.letters set resolved_at = null, resolved_by = null, resolution_seen_at = null where id = $1`,
    [id],
  );
  return getLetter(user, id);
}

export async function hideLetter(user: AuthUser, id: string): Promise<Letter> {
  await getLetter(user, id);
  assertAdmin(user);
  await query(`update public.letters set hidden_at = coalesce(hidden_at, now()) where id = $1`, [id]);
  return getLetter(user, id);
}

/** 自分のお便りの解決通知を、確認済みにする */
export async function markResolutionsSeen(user: AuthUser): Promise<number> {
  const rows = await query(
    `update public.letters set resolution_seen_at = now()
      where sender_id = $1 and resolved_at is not null and resolution_seen_at is null returning id`,
    [user.id],
  );
  return rows.length;
}
