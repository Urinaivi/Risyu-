import { addDays, jstToday } from "../../lib/date";
import { query, withTx } from "../db";
import { ApiError } from "../errors";
import type { AuthUser } from "../auth/session";
import { notifyUsers } from "../push/service";
import { ensureCatalog } from "./tickets";

const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const need = (u: AuthUser) => { if (u.role !== "member") throw new ApiError("forbidden", "この操作はポイカツの管理者だけができます"); };
const idOf = (v: string, what: string) => { if (!UUID.test(v)) throw new ApiError("not_found", `${what}が見つかりません`); return v; };

export type AdminCatalogItem = { id: string; name: string; description: string; cost: number; released: boolean };
export type AdminProposal = {
  id: string; proposerName: string; name: string; description: string; amount: number | null;
  status: "pending" | "approved" | "rejected"; createdAt: string; decidedAt: string | null;
};

/** ご褒美券管理タブの中身：券の一覧（公開前も含む）と、ご褒美案 */
export async function adminOverview(admin: AuthUser): Promise<{ catalog: AdminCatalogItem[]; proposals: AdminProposal[] }> {
  need(admin);
  await ensureCatalog();
  const [catalog, proposals] = await Promise.all([
    query<AdminCatalogItem>(`select id, name, description, cost, released from public.points_catalog where deleted_at is null order by cost, sort_order, created_at`),
    query<{ id: string; nickname: string; name: string; description: string; amount: number | null; status: AdminProposal["status"]; created_at: Date; decided_at: Date | null }>(
      `select p.id, u.nickname, p.name, p.description, p.amount, p.status, p.created_at, p.decided_at
         from public.points_proposals p join public.users u on u.id = p.proposer_id
        order by (p.status = 'pending') desc, coalesce(p.decided_at, p.created_at) desc limit 50`),
  ]);
  return {
    catalog,
    proposals: proposals.map((p) => ({
      id: p.id, proposerName: p.nickname, name: p.name, description: p.description, amount: p.amount, status: p.status,
      createdAt: p.created_at.toISOString(), decidedAt: p.decided_at ? p.decided_at.toISOString() : null,
    })),
  };
}

type Item = { name: string; description: string; cost: number; released: boolean };

export async function createCatalogItem(admin: AuthUser, i: Item): Promise<AdminCatalogItem> {
  need(admin);
  const r = await query<AdminCatalogItem>(
    `insert into public.points_catalog (name, description, cost, released, created_by, sort_order) values ($1,$2,$3,$4,$5,100) returning id, name, description, cost, released`,
    [i.name, i.description, i.cost, i.released, admin.id]);
  return r[0];
}

/** 券の内容の変更。すでに交換された券は、交換時のコピーを持っているので変わらない */
export async function updateCatalogItem(admin: AuthUser, id: string, i: Item): Promise<AdminCatalogItem> {
  need(admin); idOf(id, "ご褒美券");
  const r = await query<AdminCatalogItem>(
    `update public.points_catalog set name = $2, description = $3, cost = $4, released = $5, updated_at = now()
      where id = $1 and deleted_at is null returning id, name, description, cost, released`,
    [id, i.name, i.description, i.cost, i.released]);
  if (!r[0]) throw new ApiError("not_found", "ご褒美券が見つかりません");
  return r[0];
}

/** 削除は「消した印」だけ。持っている人のチケットは、そのまま残る */
export async function deleteCatalogItem(admin: AuthUser, id: string): Promise<void> {
  need(admin); idOf(id, "ご褒美券");
  const r = await query(`update public.points_catalog set deleted_at = now(), released = false, updated_at = now() where id = $1 and deleted_at is null returning id`, [id]);
  if (r.length === 0) throw new ApiError("not_found", "ご褒美券が見つかりません");
}

/** ご褒美案を承認：内容を（必要なら直して）、必要ポイントを決めて、公開中の券として登録する */
export async function approveProposal(admin: AuthUser, id: string, i: { name: string; description: string; cost: number }): Promise<AdminCatalogItem> {
  need(admin); idOf(id, "ご褒美案");
  const { item, proposer } = await withTx(async (tx) => {
    const p = await tx.query<{ proposer_id: string; status: string }>(`select proposer_id, status from public.points_proposals where id = $1 for update`, [id]);
    if (!p[0]) throw new ApiError("not_found", "ご褒美案が見つかりません");
    if (p[0].status !== "pending") throw new ApiError("conflict", "このご褒美案は、すでに判断済みです");
    const c = await tx.query<AdminCatalogItem>(
      `insert into public.points_catalog (name, description, cost, released, created_by, sort_order) values ($1,$2,$3,true,$4,100) returning id, name, description, cost, released`,
      [i.name, i.description, i.cost, admin.id]);
    await tx.query(`update public.points_proposals set status = 'approved', catalog_id = $2, decided_by = $3, decided_at = now() where id = $1`, [id, c[0].id, admin.id]);
    return { item: c[0], proposer: p[0].proposer_id };
  });
  if (proposer !== admin.id) await notifyUsers([proposer], "points", { title: "Risyu+", body: "ご褒美案が承認されました🎁", url: "/points", tag: "points-proposal" });
  return item;
}

export async function rejectProposal(admin: AuthUser, id: string): Promise<void> {
  need(admin); idOf(id, "ご褒美案");
  await withTx(async (tx) => {
    const p = await tx.query<{ status: string }>(`select status from public.points_proposals where id = $1 for update`, [id]);
    if (!p[0]) throw new ApiError("not_found", "ご褒美案が見つかりません");
    if (p[0].status !== "pending") throw new ApiError("conflict", "このご褒美案は、すでに判断済みです");
    await tx.query(`update public.points_proposals set status = 'rejected', decided_by = $2, decided_at = now() where id = $1`, [id, admin.id]);
  });
}

// ---------- クリア判定管理 ----------
export type AdminClears = {
  users: { id: string; nickname: string; points: number }[];
  days: { date: string; cleared: Record<string, boolean>; earned: Record<string, number> }[];
};
const SPAN = 35;

/** 2人の、直近5週間ぶん（今日まで）のクリア状況とポイント。新しい日が上 */
export async function adminClears(admin: AuthUser, now = new Date()): Promise<AdminClears> {
  need(admin);
  const today = jstToday(now);
  const from = addDays(today, -(SPAN - 1));
  const users = await query<{ id: string; nickname: string; points: number }>(
    `select u.id, u.nickname, coalesce((select sum(amount) from public.points_ledger l where l.user_id = u.id), 0)::int as points
       from public.users u order by u.created_at`);
  const [clears, earned] = await Promise.all([
    query<{ user_id: string; day: string; cleared: boolean }>(`select user_id, ${D("day")} as day, cleared from public.points_daily_clears where day >= $1`, [from]),
    query<{ user_id: string; day: string; sum: number }>(`select user_id, ${D("for_date")} as day, sum(amount)::int as sum from public.points_ledger where for_date >= $1 group by user_id, for_date`, [from]),
  ]);
  const days: AdminClears["days"] = [];
  for (let i = 0; i < SPAN; i++) {
    const date = addDays(today, -i);
    const cleared: Record<string, boolean> = {}; const e: Record<string, number> = {};
    for (const u of users) {
      cleared[u.id] = clears.some((c) => c.user_id === u.id && c.day === date && c.cleared);
      e[u.id] = earned.find((x) => x.user_id === u.id && x.day === date)?.sum ?? 0;
    }
    days.push({ date, cleared, earned: e });
  }
  return { users, days };
}
