import { randomUUID } from "node:crypto";
import { MAX_LINES, MAX_QTY } from "../../lib/gacha/trade";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { notifyUsers } from "../push/service";
import { allParts, ensureStarter, holdings, type PartView } from "./avatar";
import { getSettings, grant, lockWallet } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCK = `select pg_advisory_xact_lock(hashtextextended('gacha:exchange', 0))`;   // 売却・交換・装備は、この鍵で順番に処理する
export type Line = { partId: string; qty: number };

/** 入力の行を検査する（同じアイテムの重複・個数・行数） */
function cleanLines(lines: Line[], max = MAX_LINES): Line[] {
  if (!Array.isArray(lines) || lines.length === 0) throw new ApiError("bad_request", "アイテムを選んでください");
  if (lines.length > max) throw new ApiError("bad_request", `一度に選べるのは${max}種類までです`);
  const seen = new Set<string>();
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > MAX_QTY) throw new ApiError("bad_request", `個数は1〜${MAX_QTY}で指定してください`);
    if (seen.has(l.partId)) throw new ApiError("bad_request", "同じアイテムが重なっています");
    seen.add(l.partId);
  }
  return lines;
}

/** 持ち物から qty 個を減らす。ちょうど0になるときは行ごと消す（数は常に1以上）。足りなければ false */
async function takeItems(tx: Tx, userId: string, partId: string, qty: number): Promise<boolean> {
  const del = await tx.query(`delete from public.gacha_items where user_id=$1 and part_id=$2 and count = $3 returning 1`, [userId, partId, qty]);
  if (del.length > 0) return true;
  const upd = await tx.query(`update public.gacha_items set count = count - $3 where user_id=$1 and part_id=$2 and count > $3 returning 1`, [userId, partId, qty]);
  return upd.length > 0;
}

// ---------- 売却 ----------
export type SaleLine = { partId: string; name: string; rarity: string; qty: number; unit: number; total: number };
export type SaleResult = { dryRun: boolean; lines: SaleLine[]; total: number; balance: number | null; batchId: string | null };

/** 自分のアイテムを、自分の操作で売る。チケットの付与とアイテムの削除は、1つの取引でいっしょに行う。
 *  装備中の1個と、交換中で押さえられている分は売れない。dryRun なら確認用の計算だけをして、何も変えない */
export async function sellItems(userId: string, input: Line[], opts: { dryRun?: boolean; batchId?: string } = {}): Promise<SaleResult> {
  await ensureStarter();
  const lines = cleanLines(input, 60);
  const batchId = opts.batchId ?? randomUUID();
  if (!UUID.test(batchId)) throw new ApiError("bad_request", "リクエストIDが正しくありません");
  const parts = await allParts();
  return withTx(async (tx) => {
    await tx.query(LOCK);
    // 同じ操作の二重送信は、前回の結果をそのまま返す（二重にチケットが入らない）
    const prev = await tx.query<{ part_id: string; qty: number; unit: number; total: number }>(`select part_id, qty, unit, total from public.gacha_sales where batch_id=$1 and user_id=$2`, [batchId, userId]);
    const w = await lockWallet(tx, userId);
    if (prev.length > 0 && !opts.dryRun) {
      const ls = prev.map((r) => ({ partId: r.part_id, name: parts.get(r.part_id)?.name ?? r.part_id, rarity: parts.get(r.part_id)?.rarity ?? "N", qty: r.qty, unit: r.unit, total: r.total }));
      return { dryRun: false, lines: ls, total: ls.reduce((a, l) => a + l.total, 0), balance: w.tickets, batchId };
    }
    const hold = await holdings(tx, userId);
    const price = (await getSettings(tx)).salePrices;
    const out: SaleLine[] = lines.map((l) => {
      const p = parts.get(l.partId); const h = hold.get(l.partId);
      if (!p || !h) throw new ApiError("not_found", "持っていないアイテムは売れません");
      if (l.qty > h.free) throw new ApiError("conflict", `「${p.name}」は、売れる数が足りません（売れるのは ${h.free}個。装備中・交換中の分は売れません）`);
      const unit = price[p.rarity];
      return { partId: p.id, name: p.name, rarity: p.rarity, qty: l.qty, unit, total: unit * l.qty };
    });
    const total = out.reduce((a, l) => a + l.total, 0);
    if (opts.dryRun) return { dryRun: true, lines: out, total, balance: w.tickets, batchId: null };
    for (const l of out) {
      if (!(await takeItems(tx, userId, l.partId, l.qty))) throw new ApiError("conflict", "持っている数が変わりました。もう一度お試しください");
      await tx.query(`insert into public.gacha_sales (batch_id, user_id, part_id, qty, unit, total) values ($1,$2,$3,$4,$5,$6)`, [batchId, userId, l.partId, l.qty, l.unit, l.total]);
    }
    await grant(tx, userId, w, total, "sale", `sale:${batchId}`);
    return { dryRun: false, lines: out, total, balance: w.tickets, batchId };
  });
}

export async function saleHistory(userId: string) {
  const parts = await allParts();
  const rows = await query<{ batch_id: string; part_id: string; qty: number; unit: number; total: number; created_at: Date }>(
    `select batch_id, part_id, qty, unit, total, created_at from public.gacha_sales where user_id=$1 order by created_at desc, id limit 100`, [userId]);
  return rows.map((r) => ({ batchId: r.batch_id, partId: r.part_id, name: parts.get(r.part_id)?.name ?? r.part_id, rarity: parts.get(r.part_id)?.rarity ?? "N", qty: r.qty, unit: r.unit, total: r.total, at: r.created_at.toISOString() }));
}

// ---------- 二人間の交換 ----------
// 流れ：申請する人が「自分が渡す物」と「相手に渡してほしい物」を選び、内容を確認して申請（＝申請者の承認）→ 相手が内容を確認して承認したときだけ成立。
// どちらかが取り消し・断れば不成立。成立後は取り消せない。チケットとの交換・片方だけが渡すプレゼントは作れない。
type Ex = { id: string; from_user: string; to_user: string; status: string; created_at: Date; resolved_at: Date | null };
type ExItem = { exchange_id: string; side: "give" | "want"; part_id: string; qty: number };

async function partnerOf(userId: string): Promise<string> {
  const r = await query<{ id: string }>(`select id from public.users where id <> $1 order by created_at limit 1`, [userId]);
  if (r.length === 0) throw new ApiError("conflict", "相手がまだ登録されていません");
  return r[0].id;
}

export async function getExchange(userId: string) {
  await ensureStarter();
  const parts = await allParts();
  const partner = await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]);
  const exs = await query<Ex>(
    `select id, from_user, to_user, status, created_at, resolved_at from public.gacha_exchanges where from_user=$1 or to_user=$1 order by coalesce(resolved_at, created_at) desc limit 60`, [userId]);
  const items = exs.length === 0 ? [] : await query<ExItem>(`select exchange_id, side, part_id, qty from public.gacha_exchange_items where exchange_id = any($1)`, [exs.map((e) => e.id)]);
  const line = (e: Ex, side: "give" | "want") => items.filter((i) => i.exchange_id === e.id && i.side === side).flatMap((i) => { const p = parts.get(i.part_id); return p ? [{ part: p, qty: i.qty }] : []; });
  // give = 申請した人が渡す物 / want = 申請を受けた人が渡す物
  const view = (e: Ex) => ({ id: e.id, mine: e.from_user === userId, status: e.status, give: line(e, "give"), want: line(e, "want"), createdAt: e.created_at.toISOString(), resolvedAt: e.resolved_at?.toISOString() ?? null });
  const tradable = async (uid: string) => {
    const h = await holdings({ query }, uid);
    return [...h.entries()].flatMap(([id, x]) => { const p = parts.get(id); return p && x.free > 0 ? [{ part: p as PartView, qty: x.free }] : []; });
  };
  return {
    partner: partner[0] ?? null,
    incoming: exs.filter((e) => e.status === "pending" && e.to_user === userId).map(view),
    outgoing: exs.filter((e) => e.status === "pending" && e.from_user === userId).map(view),
    recent: exs.filter((e) => e.status !== "pending").slice(0, 30).map(view),
    myTradable: await tradable(userId),
    partnerTradable: partner[0] ? await tradable(partner[0].id) : [],
  };
}

async function checkSide(tx: Tx, userId: string, lines: Line[], parts: Map<string, PartView>, exceptId?: string) {
  const hold = await holdings(tx, userId, exceptId);
  for (const l of lines) {
    const p = parts.get(l.partId); const h = hold.get(l.partId);
    if (!p || !h) throw new ApiError("conflict", `「${p?.name ?? "アイテム"}」は、持っていないため交換に出せません`);
    if (l.qty > h.free) throw new ApiError("conflict", `「${p.name}」は、交換に出せる数が足りません（出せるのは ${h.free}個。装備中・交換中・売却済みの分は出せません）`);
  }
}

export async function requestExchange(userId: string, give: Line[], want: Line[]): Promise<string> {
  await ensureStarter();
  const g = cleanLines(give), w = cleanLines(want);
  const gs = new Set(g.map((l) => l.partId));
  if (w.some((l) => gs.has(l.partId))) throw new ApiError("bad_request", "同じアイテム同士は交換できません");
  const to = await partnerOf(userId);
  const parts = await allParts();
  const id = await withTx(async (tx) => {
    await tx.query(LOCK);
    await checkSide(tx, userId, g, parts);
    await checkSide(tx, to, w, parts);
    const r = await tx.query<{ id: string }>(`insert into public.gacha_exchanges (from_user, to_user) values ($1,$2) returning id`, [userId, to]);
    for (const l of g) await tx.query(`insert into public.gacha_exchange_items (exchange_id, side, part_id, qty) values ($1,'give',$2,$3)`, [r[0].id, l.partId, l.qty]);
    for (const l of w) await tx.query(`insert into public.gacha_exchange_items (exchange_id, side, part_id, qty) values ($1,'want',$2,$3)`, [r[0].id, l.partId, l.qty]);
    return r[0].id;
  });
  void notifyUsers([to], "points", { title: "アイテム交換のお願い", body: "ガチャの交換リクエストが届きました", url: "/gacha/exchange", tag: "gacha-exchange" });
  return id;
}

async function resolve(userId: string, id: string, action: "accept" | "decline" | "cancel") {
  if (!UUID.test(id)) throw new ApiError("not_found", "交換が見つかりません");
  const parts = await allParts();
  const other = await withTx(async (tx) => {
    await tx.query(LOCK);
    const ex = (await tx.query<Ex>(`select id, from_user, to_user, status, created_at, resolved_at from public.gacha_exchanges where id=$1 for update`, [id]))[0];
    if (!ex || (ex.from_user !== userId && ex.to_user !== userId)) throw new ApiError("not_found", "交換が見つかりません");
    if (ex.status !== "pending") throw new ApiError("conflict", "この交換は、もう終わっています（成立後の取り消しはできません）");
    if (action === "accept") {
      if (ex.to_user !== userId) throw new ApiError("forbidden", "承認できるのは、お願いされた側だけです");
      const its = await tx.query<ExItem>(`select exchange_id, side, part_id, qty from public.gacha_exchange_items where exchange_id=$1`, [id]);
      const give = its.filter((i) => i.side === "give").map((i) => ({ partId: i.part_id, qty: i.qty }));
      const want = its.filter((i) => i.side === "want").map((i) => ({ partId: i.part_id, qty: i.qty }));
      // 押さえてある分を除いても、まだ足りているかを、ここでもう一度サーバーで確かめる
      try { await checkSide(tx, ex.from_user, give, parts, ex.id); await checkSide(tx, ex.to_user, want, parts, ex.id); }
      catch { throw new ApiError("conflict", "アイテムの数が変わったため、この交換は成立できません。内容を確かめて、やり直してください"); }
      const take = async (uid: string, l: Line) => {
        if (!(await takeItems(tx, uid, l.partId, l.qty))) throw new ApiError("conflict", "持っている数が変わったため、成立できませんでした");
      };
      const put = (uid: string, l: Line) => tx.query(`insert into public.gacha_items (user_id, part_id, count) values ($1,$2,$3) on conflict (user_id, part_id) do update set count = public.gacha_items.count + $3`, [uid, l.partId, l.qty]);
      // 双方のアイテムの更新は、この1つの取引の中でまとめて行う（途中で失敗したら、全部なかったことになる）
      for (const l of give) { await take(ex.from_user, l); await put(ex.to_user, l); }
      for (const l of want) { await take(ex.to_user, l); await put(ex.from_user, l); }
    } else if (action === "cancel" && ex.from_user !== userId) {
      throw new ApiError("forbidden", "取り消せるのは、申請した側だけです。断るときは「ことわる」を使ってください");
    } else if (action === "decline" && ex.to_user !== userId) {
      throw new ApiError("forbidden", "断れるのは、お願いされた側だけです");
    }
    await tx.query(`update public.gacha_exchanges set status=$2, resolved_at=now() where id=$1`, [id, action === "accept" ? "completed" : action === "decline" ? "declined" : "cancelled"]);
    return ex.from_user === userId ? ex.to_user : ex.from_user;
  });
  const msg = { accept: "交換が成立しました", decline: "交換がことわられました", cancel: "交換のお願いが取り消されました" }[action];
  void notifyUsers([other], "points", { title: "アイテム交換", body: msg, url: "/gacha/exchange", tag: "gacha-exchange" });
}
export const acceptExchange = (u: string, id: string) => resolve(u, id, "accept");
export const declineExchange = (u: string, id: string) => resolve(u, id, "decline");
export const cancelExchange = (u: string, id: string) => resolve(u, id, "cancel");
