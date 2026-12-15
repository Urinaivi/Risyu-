import { addDays, isValidDate, jstToday } from "../../lib/date";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import type { AuthUser } from "../auth/session";
import { notifyUsers } from "../push/service";
import { addLedger, balanceOf, lockUser } from "./service";

const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pt = (n: number) => `${n.toLocaleString("ja-JP")}ポイント`;
const idOf = (v: string, what: string) => { if (!UUID.test(v)) throw new ApiError("not_found", `${what}が見つかりません`); return v; };
const ago = (d: Date) => d.toISOString();

// ---------- ご褒美券マスタ ----------
const DEFAULT_ITEMS = [
  { name: "ご褒美券", cost: 1000, description: "既存の無料の範囲内で、30分間のご褒美を受けられます。" },
  { name: "スーパーご褒美券", cost: 1500, description: "300円以内のご褒美を受けられます。お金がかからないご褒美の場合は、ご褒美券より長い、1時間のご褒美になります。" },
  { name: "ハイパーご褒美券", cost: 3000, description: "800円以内のご褒美を受けられます。" },
  { name: "絶対王政権", cost: 6000, description: "実現できうる限りのお願いごとを聞いてもらえます。お金がかかる場合は1,500円以内です。相手に無理なお願いを強制するものではなく、実現可能な範囲で使います。" },
];

/** 最初に1回だけ、4種類の券を入れる（あとで管理者が消しても、入れ直さない） */
export async function ensureCatalog(): Promise<void> {
  const done = await query(`select 1 from public.points_meta where key = 'catalog_seeded'`);
  if (done.length > 0) return;
  await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('points:catalog-seed', 0))`);
    if ((await tx.query(`select 1 from public.points_meta where key = 'catalog_seeded'`)).length > 0) return;
    if ((await tx.query(`select 1 from public.points_catalog limit 1`)).length === 0) {
      let i = 0;
      for (const it of DEFAULT_ITEMS) {
        await tx.query(`insert into public.points_catalog (name, description, cost, sort_order) values ($1,$2,$3,$4)`, [it.name, it.description, it.cost, ++i * 10]);
      }
    }
    await tx.query(`insert into public.points_meta (key, value) values ('catalog_seeded', '1') on conflict do nothing`);
  });
}

export type CatalogItem = { id: string; name: string; description: string; cost: number };
export async function listCatalog(): Promise<{ items: CatalogItem[] }> {
  await ensureCatalog();
  const rows = await query<CatalogItem>(
    `select id, name, description, cost from public.points_catalog where released and deleted_at is null order by cost, sort_order, created_at`,
  );
  return { items: rows };
}

// ---------- チケット ----------
export type TicketStatus = "unused" | "requested" | "used" | "cancelled";
export type Ticket = {
  id: string; name: string; description: string; cost: number; status: TicketStatus; acquiredAt: string;
  usedOn: string | null; usedAt: string | null;
  request: { id: string; desiredOn: string; requestedAt: string } | null;
};
type TRow = {
  id: string; name: string; description: string; cost: number; status: TicketStatus; acquired_at: Date;
  used_on: string | null; used_at: Date | null; req_id: string | null; desired_on: string | null; requested_at: Date | null;
};
const TCOLS = `t.id, t.name, t.description, t.cost, t.status, t.acquired_at, ${D("t.used_on")} as used_on, t.used_at,
  r.id as req_id, ${D("r.desired_on")} as desired_on, r.requested_at`;
const TFROM = `public.points_tickets t left join public.points_ticket_requests r on r.ticket_id = t.id and r.status = 'pending'`;
const toTicket = (r: TRow): Ticket => ({
  id: r.id, name: r.name, description: r.description, cost: r.cost, status: r.status, acquiredAt: ago(r.acquired_at),
  usedOn: r.used_on, usedAt: r.used_at ? ago(r.used_at) : null,
  request: r.req_id ? { id: r.req_id, desiredOn: r.desired_on!, requestedAt: ago(r.requested_at!) } : null,
});

export async function listTickets(user: AuthUser): Promise<{ mine: Ticket[]; used: Ticket[] }> {
  const rows = await query<TRow>(
    `select ${TCOLS} from ${TFROM} where t.owner_id = $1 and t.status in ('unused','requested','used')
      order by case t.status when 'used' then t.used_at else t.acquired_at end desc`, [user.id],
  );
  const all = rows.map(toTicket);
  return { mine: all.filter((t) => t.status !== "used"), used: all.filter((t) => t.status === "used") };
}

async function partnerOf(userId: string): Promise<string | null> {
  return (await query<{ id: string }>(`select id from public.users where id <> $1 order by created_at limit 1`, [userId]))[0]?.id ?? null;
}

/** ポイントを使って、ご褒美券と交換する */
export async function exchange(user: AuthUser, i: { catalogId: string; expectedCost: number; requestId: string }): Promise<{ ticket: Ticket; points: number }> {
  idOf(i.catalogId, "ご褒美券"); idOf(i.requestId, "リクエスト");
  await ensureCatalog();
  const id = await withTx(async (tx) => {
    await lockUser(tx, user.id);
    const dup = await tx.query<{ id: string }>(`select id from public.points_tickets where owner_id = $1 and request_id = $2`, [user.id, i.requestId]);
    if (dup[0]) return dup[0].id; // 同じ交換を2回送っても、1枚だけ
    const c = (await tx.query<{ name: string; description: string; cost: number; released: boolean; deleted_at: Date | null }>(
      `select name, description, cost, released, deleted_at from public.points_catalog where id = $1`, [i.catalogId]))[0];
    if (!c || !c.released || c.deleted_at) throw new ApiError("conflict", "このご褒美券は、いまは交換できません");
    if (c.cost !== i.expectedCost) throw new ApiError("conflict", `必要ポイントが変わりました（現在は${pt(c.cost)}）。画面を開き直して、もう一度お試しください`);
    const bal = await balanceOf(tx, user.id);
    if (bal < c.cost) throw new ApiError("conflict", `ポイントが足りません（あと${pt(c.cost - bal)}）`);
    const t = (await tx.query<{ id: string }>(
      `insert into public.points_tickets (owner_id, request_id, catalog_id, name, description, cost) values ($1,$2,$3,$4,$5,$6) returning id`,
      [user.id, i.requestId, i.catalogId, c.name, c.description, c.cost]))[0];
    await addLedger(tx, { userId: user.id, kind: "spend", amount: -c.cost, forDate: null, note: `「${c.name}」と交換`, by: user.id, ticketId: t.id });
    return t.id;
  });
  const t = (await query<TRow>(`select ${TCOLS} from ${TFROM} where t.id = $1`, [id]))[0];
  const points = (await query<{ b: number }>(`select coalesce(sum(amount),0)::int as b from public.points_ledger where user_id = $1`, [user.id]))[0].b;
  return { ticket: toTicket(t), points };
}

async function lockedTicket(tx: Tx, user: AuthUser, ticketId: string) {
  const t = (await tx.query<{ id: string; owner_id: string; status: TicketStatus; name: string; cost: number }>(
    `select id, owner_id, status, name, cost from public.points_tickets where id = $1 for update`, [ticketId]))[0];
  if (!t || t.owner_id !== user.id) throw new ApiError("not_found", "チケットが見つかりません");
  return t;
}

/** 交換を取り消して、交換時に使った分のポイントを全額返す。使用済みは取り消せない */
export async function cancelTicket(user: AuthUser, ticketId: string): Promise<{ points: number }> {
  idOf(ticketId, "チケット");
  return withTx(async (tx) => {
    await lockUser(tx, user.id);
    const t = await lockedTicket(tx, user, ticketId);
    if (t.status === "used") throw new ApiError("conflict", "使用済みのチケットは取り消せません");
    if (t.status === "cancelled") throw new ApiError("conflict", "このチケットは、すでに取り消されています");
    await tx.query(`update public.points_ticket_requests set status = 'withdrawn' where ticket_id = $1 and status = 'pending'`, [t.id]);
    await tx.query(`update public.points_tickets set status = 'cancelled', cancelled_at = now() where id = $1`, [t.id]);
    const after = await addLedger(tx, { userId: user.id, kind: "refund", amount: t.cost, forDate: null, note: `「${t.name}」の交換を取り消し`, by: user.id, ticketId: t.id });
    return { points: after };
  });
}

/** 使いたい日を決めて、相手に申請する */
export async function requestUse(user: AuthUser, ticketId: string, desiredOn: string, now = new Date()): Promise<Ticket> {
  idOf(ticketId, "チケット");
  const today = jstToday(now);
  if (!isValidDate(desiredOn)) throw new ApiError("bad_request", "使用希望日が正しくありません");
  if (desiredOn < today) throw new ApiError("bad_request", "使用希望日は、今日以降の日付にしてください");
  if (desiredOn > addDays(today, 365)) throw new ApiError("bad_request", "使用希望日は、1年以内にしてください");
  const partner = await partnerOf(user.id);
  if (!partner) throw new ApiError("conflict", "申請する相手がいません");
  const name = await withTx(async (tx) => {
    await lockUser(tx, user.id);
    const t = await lockedTicket(tx, user, ticketId);
    if (t.status === "requested") throw new ApiError("conflict", "このチケットは、すでに申請中です");
    if (t.status !== "unused") throw new ApiError("conflict", t.status === "used" ? "使用済みのチケットです" : "取り消されたチケットは使えません");
    await tx.query(`insert into public.points_ticket_requests (ticket_id, requested_by, desired_on) values ($1,$2,$3)`, [t.id, user.id, desiredOn]);
    await tx.query(`update public.points_tickets set status = 'requested' where id = $1`, [t.id]);
    return t.name;
  });
  await notifyUsers([partner], "points", { title: "Risyu+", body: "ご褒美券の使用申請が届きました🎁", url: "/points", tag: "points-request" });
  void name;
  return (await query<TRow>(`select ${TCOLS} from ${TFROM} where t.id = $1`, [ticketId]).then((r) => toTicket(r[0])));
}

/** 申請を取り下げて、チケットを「未使用」に戻す（日付を選び直したいとき） */
export async function withdrawRequest(user: AuthUser, ticketId: string): Promise<Ticket> {
  idOf(ticketId, "チケット");
  await withTx(async (tx) => {
    await lockUser(tx, user.id);
    const t = await lockedTicket(tx, user, ticketId);
    if (t.status !== "requested") throw new ApiError("conflict", "申請中のチケットではありません（承認済みの場合は、取り下げできません）");
    await tx.query(`update public.points_ticket_requests set status = 'withdrawn' where ticket_id = $1 and status = 'pending'`, [t.id]);
    await tx.query(`update public.points_tickets set status = 'unused' where id = $1`, [t.id]);
  });
  return (await query<TRow>(`select ${TCOLS} from ${TFROM} where t.id = $1`, [ticketId])).map(toTicket)[0];
}

/** 申請された側だけが承認できる。承認するとチケットが使用済みになる */
export async function approveRequest(user: AuthUser, requestId: string): Promise<{ ticket: Ticket }> {
  idOf(requestId, "申請");
  const r = await query<{ ticket_id: string; owner_id: string }>(
    `select r.ticket_id, t.owner_id from public.points_ticket_requests r join public.points_tickets t on t.id = r.ticket_id where r.id = $1`, [requestId]);
  if (!r[0]) throw new ApiError("not_found", "申請が見つかりません");
  const ownerId = r[0].owner_id;
  if (ownerId === user.id) throw new ApiError("forbidden", "自分の申請は、自分では承認できません");
  const info = await withTx(async (tx) => {
    await lockUser(tx, ownerId);
    const t = (await tx.query<{ id: string; status: TicketStatus; name: string }>(
      `select id, status, name from public.points_tickets where id = $1 for update`, [r[0].ticket_id]))[0];
    const req = (await tx.query<{ status: string; desired_on: string; requested_by: string }>(
      `select status, ${D("desired_on")} as desired_on, requested_by from public.points_ticket_requests where id = $1 for update`, [requestId]))[0];
    if (req.status === "approved" || t.status === "used") throw new ApiError("conflict", "この申請は、すでに承認されています");
    if (req.status !== "pending" || t.status !== "requested") throw new ApiError("conflict", "この申請は、取り下げられたか、取り消されています");
    await tx.query(`update public.points_ticket_requests set status = 'approved', decided_by = $2, decided_at = now() where id = $1`, [requestId, user.id]);
    await tx.query(`update public.points_tickets set status = 'used', used_on = $2, used_at = now() where id = $1`, [t.id, req.desired_on]);
    const who = await tx.query<{ nickname: string }>(`select nickname from public.users where id = $1`, [user.id]);
    await tx.query(
      `insert into public.points_notices (user_id, kind, ticket_id, message) values ($1,'approved',$2,$3)`,
      [req.requested_by, t.id, `${who[0].nickname}さんが「${t.name}」の使用を承認しました（${req.desired_on.slice(5, 7).replace(/^0/, "")}/${req.desired_on.slice(8).replace(/^0/, "")}）`],
    );
    return { ticketId: t.id, requester: req.requested_by };
  });
  await notifyUsers([info.requester], "points", { title: "Risyu+", body: "ご褒美券の使用が承認されました🎉", url: "/points", tag: "points-approved" });
  const t = (await query<TRow>(`select ${TCOLS} from ${TFROM} where t.id = $1`, [info.ticketId]))[0];
  return { ticket: toTicket(t) };
}

// ---------- ご褒美案の申請 ----------
export async function createProposal(user: AuthUser, i: { name: string; description: string; amount: number | null }): Promise<void> {
  const id = await withTx(async (tx) => {
    const pending = await tx.query<{ n: number }>(`select count(*)::int as n from public.points_proposals where proposer_id = $1 and status = 'pending'`, [user.id]);
    if (pending[0].n >= 20) throw new ApiError("conflict", "承認待ちの申請が多すぎます。承認されてから、また申請してください");
    const p = await tx.query<{ id: string }>(
      `insert into public.points_proposals (proposer_id, name, description, amount) values ($1,$2,$3,$4) returning id`,
      [user.id, i.name, i.description, i.amount]);
    await tx.query(
      `insert into public.points_notices (user_id, kind, proposal_id, message) values ($1,'proposal_sent',$2,$3)`,
      [user.id, p[0].id, `ご褒美案「${i.name}」を申請しました。管理者の承認をお待ちください`]);
    return p[0].id;
  });
  void id;
  const admins = (await query<{ id: string }>(`select id from public.users where role = 'member' and id <> $1`, [user.id])).map((r) => r.id);
  await notifyUsers(admins, "points", { title: "Risyu+", body: "ご褒美案が申請されました✨", url: "/points", tag: "points-proposal" });
}

// ---------- ホームに出す知らせ ----------
export type Inbox = {
  requests: { id: string; ticketId: string; ticketName: string; description: string; requesterName: string; desiredOn: string; requestedAt: string }[];
  notices: { id: string; kind: "approved" | "proposal_sent"; message: string; ticketId: string | null; createdAt: string }[];
};
export async function getInbox(user: AuthUser): Promise<Inbox> {
  const [reqs, notices] = await Promise.all([
    query<{ id: string; ticket_id: string; name: string; description: string; nickname: string; desired_on: string; requested_at: Date }>(
      `select r.id, r.ticket_id, t.name, t.description, u.nickname, ${D("r.desired_on")} as desired_on, r.requested_at
         from public.points_ticket_requests r
         join public.points_tickets t on t.id = r.ticket_id
         join public.users u on u.id = r.requested_by
        where r.status = 'pending' and r.requested_by <> $1 order by r.requested_at`, [user.id]),
    query<{ id: string; kind: "approved" | "proposal_sent"; message: string; ticket_id: string | null; created_at: Date }>(
      `select id, kind, message, ticket_id, created_at from public.points_notices where user_id = $1 and read_at is null order by created_at desc limit 20`, [user.id]),
  ]);
  return {
    requests: reqs.map((r) => ({ id: r.id, ticketId: r.ticket_id, ticketName: r.name, description: r.description, requesterName: r.nickname, desiredOn: r.desired_on, requestedAt: ago(r.requested_at) })),
    notices: notices.map((n) => ({ id: n.id, kind: n.kind, message: n.message, ticketId: n.ticket_id, createdAt: ago(n.created_at) })),
  };
}

export async function readNotice(user: AuthUser, id: string): Promise<void> {
  idOf(id, "お知らせ");
  await query(`update public.points_notices set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2`, [id, user.id]);
}

/** 承認された自分のチケット1枚（お知らせから開くための詳細） */
export async function getTicket(user: AuthUser, id: string): Promise<Ticket> {
  idOf(id, "チケット");
  const r = await query<TRow>(`select ${TCOLS} from ${TFROM} where t.id = $1 and t.owner_id = $2`, [id, user.id]);
  if (!r[0]) throw new ApiError("not_found", "チケットが見つかりません");
  return toTicket(r[0]);
}
