import { Buffer } from "node:buffer";
import { isUniqueViolation, query, withTx } from "../db";
import { ApiError } from "../errors";
import { assertCurrentPassword, nicknameKey } from "../auth/service";
import { checkPasswordPolicy, hashSecret, verifySecret } from "../auth/password";
import type { AuthUser } from "../auth/session";

export const AVATAR_MAX_BYTES = 100 * 1024;
export type Theme = "light" | "dark";

export async function getProfile(user: AuthUser) {
  const rows = await query<{ nickname: string; avatar: string | null; theme: Theme | null; theme_color: string | null }>(
    `select u.nickname, u.avatar, s.theme, s.theme_color from public.users u
       left join public.user_settings s on s.user_id = u.id where u.id = $1`,
    [user.id],
  );
  const r = rows[0];
  return { id: user.id, nickname: r.nickname, role: user.role, avatar: r.avatar, theme: (r.theme ?? "light") as Theme, themeColor: r.theme_color };
}

export async function getAppearance(userId: string): Promise<{ theme: Theme; themeColor: string | null }> {
  const rows = await query<{ theme: Theme; theme_color: string | null }>(
    `select theme, theme_color from public.user_settings where user_id = $1`,
    [userId],
  );
  return { theme: rows[0]?.theme ?? "light", themeColor: rows[0]?.theme_color ?? null };
}

/** 二人の名前と、アイコンの版（アイコンがない人は null）。アイコンの画像そのものは、別のURLで配る */
export async function getPeople() {
  const rows = await query<{ id: string; nickname: string; role: "admin" | "member"; avatar_v: string | null }>(
    `select id, nickname, role,
            case when avatar is null then null else (extract(epoch from updated_at) * 1000)::bigint::text end as avatar_v
       from public.users order by role`,
  );
  return rows.map((r) => ({ id: r.id, nickname: r.nickname, role: r.role, avatarV: r.avatar_v }));
}

export async function getAvatarBytes(userId: string): Promise<Buffer | null> {
  const rows = await query<{ avatar: string | null }>(`select avatar from public.users where id = $1`, [userId]);
  const m = rows[0]?.avatar ? /^data:image\/jpeg;base64,(.+)$/.exec(rows[0].avatar) : null;
  return m ? Buffer.from(m[1], "base64") : null;
}

/** 画像は、縮小済みのJPEG（data URL）で100KB以下のものだけ受け付ける。中身も確認する */
export function checkAvatar(dataUrl: string): void {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!m) throw new ApiError("bad_request", "画像はJPEG形式にしてください");
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > AVATAR_MAX_BYTES) throw new ApiError("bad_request", "画像が大きすぎます（100KB以下にしてください）");
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    throw new ApiError("bad_request", "画像の形式が正しくありません");
}

export async function updateProfile(
  user: AuthUser,
  input: { nickname?: string; avatar?: string | null },
) {
  if (input.avatar) checkAvatar(input.avatar);
  const sets: string[] = [];
  const params: unknown[] = [user.id];
  if (input.nickname !== undefined) {
    params.push(input.nickname, nicknameKey(input.nickname));
    sets.push(`nickname = $${params.length - 1}`, `nickname_key = $${params.length}`);
  }
  if (input.avatar !== undefined) {
    params.push(input.avatar);
    sets.push(`avatar = $${params.length}`);
  }
  if (sets.length === 0) throw new ApiError("bad_request", "変更する内容がありません");
  try {
    await query(`update public.users set ${sets.join(", ")} where id = $1`, params);
  } catch (err) {
    if (isUniqueViolation(err, "users_nickname_key_unique"))
      throw new ApiError("conflict", "そのニックネームは使えません。別のニックネームにしてください");
    throw err;
  }
  return getProfile(user);
}

/** theme / themeColor は、渡されたものだけ変える。themeColor に null を渡すと、標準の色に戻す */
export async function updateSettings(
  user: AuthUser,
  input: { theme?: Theme; themeColor?: string | null },
): Promise<{ theme: Theme; themeColor: string | null }> {
  const cur = await getAppearance(user.id);
  const theme = input.theme ?? cur.theme;
  const themeColor = input.themeColor === undefined ? cur.themeColor : input.themeColor;
  await query(
    `insert into public.user_settings (user_id, theme, theme_color) values ($1, $2, $3)
     on conflict (user_id) do update set theme = excluded.theme, theme_color = excluded.theme_color`,
    [user.id, theme, themeColor],
  );
  return { theme, themeColor };
}

/** パスワード変更：今のパスワードを確認し、ほかの端末のログインは無効にする */
export async function changePassword(
  user: AuthUser,
  currentTokenHash: string,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  await assertCurrentPassword(user, input.currentPassword);
  const nick = (await getProfile(user)).nickname;
  const policy = checkPasswordPolicy(input.newPassword, nick);
  if (policy) throw new ApiError("bad_request", policy);
  const rows = await query<{ password_hash: string }>(`select password_hash from public.users where id = $1`, [user.id]);
  if (rows[0] && (await verifySecret(input.newPassword, rows[0].password_hash)))
    throw new ApiError("bad_request", "今のパスワードとは別のパスワードにしてください");
  const hash = await hashSecret(input.newPassword);
  await withTx(async (tx) => {
    await tx.query(`update public.users set password_hash = $2 where id = $1`, [user.id, hash]);
    await tx.query(`delete from public.sessions where user_id = $1 and token_hash <> $2`, [user.id, currentTokenHash]);
  });
}
