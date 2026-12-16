import { addDays, jstToday } from "../../lib/date";
import {
  DEFAULT_EQUIPMENT, MAX_OUTFITS, STARTER_THEME, layerList, normalizeEquipment, validateEquipment,
  type Equipment, type PartLite,
} from "../../lib/gacha/avatar";
import type { Category, Rarity } from "../../lib/gacha/engine";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { notifyUsers } from "../push/service";
import { motionTier } from "../../lib/gacha/behavior";
import { ensureSeed, rescueStatus } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: string, what: string) => { if (!UUID.test(v)) throw new ApiError("not_found", `${what}が見つかりません`); return v; };

// ---------- 初期パーツ（全員が最初から持つ。交換や図鑑の対象外） ----------
const STARTERS: { id: string; name: string; category: Category; order: number }[] = [
  { id: "starter-eyes", name: "基本の目", category: "eyes", order: 50 },
  { id: "starter-mouth", name: "基本の口", category: "mouth", order: 40 },
  { id: "starter-front", name: "基本の前髪", category: "front_hair", order: 60 },
  { id: "starter-back", name: "基本の後ろ髪", category: "back_hair", order: 10 },
];
let starterDone = false;
export async function ensureStarter(): Promise<void> {
  await ensureSeed();
  if (starterDone) return;
  if ((await query(`select 1 from public.gacha_themes where id = $1`, [STARTER_THEME])).length === 0) {
    await withTx(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:starter', 0))`);
      await tx.query(
        `insert into public.gacha_themes (id,name,kind,starts_at,sort_order,published) values ($1,'スターター','permanent','2026-01-01T00:00:00+09:00',99,false) on conflict do nothing`, [STARTER_THEME]);
      for (const p of STARTERS)
        await tx.query(
          `insert into public.gacha_parts (id,theme_id,name,category,rarity,image_path,layer_order,in_pool,sort_order) values ($1,$2,$3,$4,'N',$5,$6,false,$7) on conflict do nothing`,
          [p.id, STARTER_THEME, p.name, p.category, `/gacha/parts/${p.id}.png`, p.order, 90 + p.order]);
    });
  }
  starterDone = true;
}

type PartRow = { id: string; theme_id: string; name: string; description: string | null; category: Category; rarity: Rarity; image_path: string | null; layer_order: number; in_pool: boolean };
export type PartView = { id: string; themeId: string; name: string; description: string | null; category: Category; rarity: Rarity; imagePath: string | null; layerOrder: number };
const pv = (r: PartRow): PartView => ({ id: r.id, themeId: r.theme_id, name: r.name, description: r.description, category: r.category, rarity: r.rarity, imagePath: r.image_path, layerOrder: r.layer_order });
const SEL = `id, theme_id, name, description, category, rarity, image_path, layer_order, in_pool`;

async function allParts(q: Pick<Tx, "query"> = { query }): Promise<Map<string, PartView>> {
  return new Map((await q.query<PartRow>(`select ${SEL} from public.gacha_parts`)).map((r) => [r.id, pv(r)]));
}
/** 持っている数（初期パーツは全員1個） */
async function ownedCounts(q: Pick<Tx, "query">, userId: string): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const s of STARTERS) m.set(s.id, 1);
  for (const r of await q.query<{ part_id: string; count: number }>(`select part_id, count from public.gacha_items where user_id=$1`, [userId])) m.set(r.part_id, r.count);
  return m;
}

// ---------- アバター ----------
async function loadEquipment(q: Pick<Tx, "query">, userId: string) {
  const r = await q.query<{ name: string | null; equipment: unknown }>(`select name, equipment from public.gacha_avatars where user_id=$1`, [userId]);
  return { name: r[0]?.name ?? null, equipment: r[0] ? normalizeEquipment(r[0].equipment) : DEFAULT_EQUIPMENT };
}

// motion と rescue は、本人の分だけ返す。相手の分は、相手に見せない（内部の仕組みなので）
export type AvatarView = { userId: string; nickname: string; avatarName: string | null; streak: number; layers: string[]; isMe: boolean; motion?: number; rescue?: { strokes: number; target: number } | null };

export async function getAvatars(userId: string, now = new Date()): Promise<{ avatars: AvatarView[] }> {
  await ensureStarter();
  const parts = await allParts();
  const today = jstToday(now);
  const users = await query<{ id: string; nickname: string; role: string }>(`select id, nickname, role from public.users order by (id = $1) desc, role`, [userId]);
  const out: AvatarView[] = [];
  for (const u of users) {
    const a = await loadEquipment({ query }, u.id);
    const l = (await query<{ streak: number; last_date: string }>(`select streak, to_char(last_date,'YYYY-MM-DD') as last_date from public.gacha_login where user_id=$1`, [u.id]))[0];
    const streak = l && l.last_date >= addDays(today, -1) ? l.streak : 0;
    // 持っていないパーツが残っていても、見た目には出さない
    const me = u.id === userId;
    out.push({
      userId: u.id, nickname: u.nickname, avatarName: a.name, streak, isMe: me, layers: layerList(a.equipment, (id) => parts.get(id)),
      ...(me ? { motion: motionTier(streak), rescue: await rescueStatus({ query }, u.id, now) } : {}),
    });
  }
  return { avatars: out };
}

export async function getDress(userId: string) {
  await ensureStarter();
  const parts = await allParts();
  const counts = await ownedCounts({ query }, userId);
  const cur = await loadEquipment({ query }, userId);
  const outfits = await query<{ id: string; name: string; equipment: unknown }>(`select id, name, equipment from public.gacha_outfits where user_id=$1 order by sort_order, created_at`, [userId]);
  const owned = [...counts.entries()].flatMap(([id, count]) => { const p = parts.get(id); return p ? [{ ...p, count }] : []; });
  return {
    avatarName: cur.name,
    equipment: cur.equipment,
    defaultEquipment: DEFAULT_EQUIPMENT,
    owned,
    outfits: outfits.map((o) => ({ id: o.id, name: o.name, equipment: normalizeEquipment(o.equipment) })),
    maxOutfits: MAX_OUTFITS,
  };
}

async function check(tx: Pick<Tx, "query">, userId: string, eq: Equipment) {
  const parts = await allParts(tx);
  const counts = await ownedCounts(tx, userId);
  const err = validateEquipment(eq, (id): PartLite | undefined => parts.get(id), (id) => counts.has(id));
  if (err) throw new ApiError("bad_request", err);
}

/** 自分のアバターだけを保存する。相手のものは、この関数では触れない */
export async function saveAvatar(userId: string, input: { equipment?: unknown; name?: string | null }): Promise<{ equipment: Equipment; avatarName: string | null }> {
  await ensureStarter();
  return withTx(async (tx) => {
    const cur = await loadEquipment(tx, userId);
    let eq = cur.equipment;
    if (input.equipment !== undefined) { eq = normalizeEquipment(input.equipment); await check(tx, userId, eq); }
    const name = input.name === undefined ? cur.name : (input.name?.trim() || null);
    await tx.query(
      `insert into public.gacha_avatars (user_id, name, equipment) values ($1,$2,$3)
       on conflict (user_id) do update set name = excluded.name, equipment = excluded.equipment, updated_at = now()`,
      [userId, name, JSON.stringify(eq)]);
    return { equipment: eq, avatarName: name };
  });
}

// ---------- コーデ ----------
export async function addOutfit(userId: string, name: string, equipment: unknown) {
  await ensureStarter();
  const eq = normalizeEquipment(equipment);
  await check({ query }, userId, eq);
  try {
    const r = await query<{ id: string }>(
      `insert into public.gacha_outfits (user_id, name, equipment, sort_order) values ($1,$2,$3,(select coalesce(max(sort_order),0)+1 from public.gacha_outfits where user_id=$1)) returning id`,
      [userId, name.trim(), JSON.stringify(eq)]);
    return { id: r[0].id, name: name.trim(), equipment: eq };
  } catch (e) {
    if ((e as { code?: string }).code === "23514") throw new ApiError("conflict", `コーデは${MAX_OUTFITS}種類までです。使わないものを消してください`);
    throw e;
  }
}
export async function renameOutfit(userId: string, id: string, name: string) {
  const r = await query(`update public.gacha_outfits set name=$3 where id=$1 and user_id=$2 returning id`, [idOf(id, "コーデ"), userId, name.trim()]);
  if (r.length === 0) throw new ApiError("not_found", "コーデが見つかりません");
}
export async function deleteOutfit(userId: string, id: string) {
  const r = await query(`delete from public.gacha_outfits where id=$1 and user_id=$2 returning id`, [idOf(id, "コーデ"), userId]);
  if (r.length === 0) throw new ApiError("not_found", "コーデが見つかりません");
}
export async function reorderOutfits(userId: string, ids: string[]) {
  await withTx(async (tx) => {
    const mine = (await tx.query<{ id: string }>(`select id from public.gacha_outfits where user_id=$1`, [userId])).map((r) => r.id);
    if (ids.length !== mine.length || !ids.every((i) => mine.includes(i)) || new Set(ids).size !== ids.length) throw new ApiError("bad_request", "並び順が正しくありません");
    for (let i = 0; i < ids.length; i++) await tx.query(`update public.gacha_outfits set sort_order=$3 where id=$1 and user_id=$2`, [ids[i], userId, i + 1]);
  });
}

// ---------- 図鑑 ----------
export async function getDex(userId: string, now = new Date()) {
  await ensureStarter();
  const themes = await query<{ id: string; name: string; kind: string; ends_at: Date | null }>(
    `select id, name, kind, ends_at from public.gacha_themes where published and starts_at <= $1 order by sort_order, id`, [now]);
  const parts = (await query<PartRow>(`select ${SEL} from public.gacha_parts where in_pool and theme_id = any($1) order by sort_order, id`, [themes.map((t) => t.id)])).map(pv);
  const counts = await ownedCounts({ query }, userId);
  return {
    themes: themes.map((t) => ({ id: t.id, name: t.name, kind: t.kind, ended: t.ends_at !== null && t.ends_at <= now })),
    parts: parts.map((p) => ({ ...p, count: counts.get(p.id) ?? 0 })),
  };
}

// ---------- アルバム（本人だけ） ----------
const ALBUM_KEEP = 60;
export async function addAlbum(userId: string, mime: "image/jpeg" | "image/png", data: string, meta: unknown) {
  return withTx(async (tx) => {
    const r = await tx.query<{ id: string }>(`insert into public.gacha_albums (user_id, mime, data, meta) values ($1,$2,$3,$4) returning id`, [userId, mime, data, JSON.stringify(meta)]);
    // 容量を使いすぎないよう、新しい60枚だけ残す
    await tx.query(`delete from public.gacha_albums where user_id=$1 and id not in (select id from public.gacha_albums where user_id=$1 order by created_at desc, id limit ${ALBUM_KEEP})`, [userId]);
    return r[0].id;
  });
}
export async function listAlbums(userId: string) {
  const rows = await query<{ id: string; meta: unknown; created_at: Date }>(`select id, meta, created_at from public.gacha_albums where user_id=$1 order by created_at desc, id`, [userId]);
  return rows.map((r) => ({ id: r.id, meta: r.meta, createdAt: r.created_at.toISOString() }));
}
export async function loadAlbum(userId: string, id: string) {
  const r = await query<{ mime: string; data: string }>(`select mime, data from public.gacha_albums where id=$1 and user_id=$2`, [idOf(id, "画像"), userId]);
  if (r.length === 0) throw new ApiError("not_found", "画像が見つかりません");
  return r[0];
}
export async function deleteAlbum(userId: string, id: string) {
  const r = await query(`delete from public.gacha_albums where id=$1 and user_id=$2 returning id`, [idOf(id, "画像"), userId]);
  if (r.length === 0) throw new ApiError("not_found", "画像が見つかりません");
}

// ---------- パーツ交換 ----------
type Ex = { id: string; from_user: string; to_user: string; give_part: string; want_part: string; status: string; created_at: Date; resolved_at: Date | null };

/** 交換に出せる数 = 持っている数 − 1（手元に最低1個） − 申請中で押さえられている数 */
async function available(q: Pick<Tx, "query">, userId: string, partId: string, exceptId?: string): Promise<number> {
  const have = (await q.query<{ count: number }>(`select count from public.gacha_items where user_id=$1 and part_id=$2`, [userId, partId]))[0]?.count ?? 0;
  const held = (await q.query<{ n: number }>(
    `select count(*)::int as n from public.gacha_exchanges where status='pending' and ($3::uuid is null or id <> $3)
       and ((from_user=$1 and give_part=$2) or (to_user=$1 and want_part=$2))`, [userId, partId, exceptId ?? null]))[0].n;
  return have - 1 - held;
}

async function partnerOf(userId: string): Promise<string> {
  const r = await query<{ id: string }>(`select id from public.users where id <> $1 order by created_at limit 1`, [userId]);
  if (r.length === 0) throw new ApiError("conflict", "相手がまだ登録されていません");
  return r[0].id;
}

export async function getExchange(userId: string) {
  await ensureStarter();
  const parts = await allParts();
  const partner = await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]);
  const view = (r: Ex) => ({ id: r.id, mine: r.from_user === userId, status: r.status, give: parts.get(r.give_part) ?? null, want: parts.get(r.want_part) ?? null, createdAt: r.created_at.toISOString() });
  const open = await query<Ex>(`select * from public.gacha_exchanges where status='pending' and (from_user=$1 or to_user=$1) order by created_at`, [userId]);
  const recent = await query<Ex>(`select * from public.gacha_exchanges where status <> 'pending' and (from_user=$1 or to_user=$1) order by resolved_at desc limit 20`, [userId]);
  const dups = async (uid: string) => {
    const rows = await query<{ part_id: string }>(`select part_id from public.gacha_items where user_id=$1 and count >= 2`, [uid]);
    const out: PartView[] = [];
    for (const r of rows) { const p = parts.get(r.part_id); if (p && (await available({ query }, uid, r.part_id)) >= 1) out.push(p); }
    return out;
  };
  return {
    partner: partner[0] ?? null,
    incoming: open.filter((r) => r.to_user === userId).map(view),
    outgoing: open.filter((r) => r.from_user === userId).map(view),
    recent: recent.map(view),
    myTradable: await dups(userId),
    partnerTradable: partner[0] ? await dups(partner[0].id) : [],
  };
}

export async function requestExchange(userId: string, give: string, want: string): Promise<string> {
  const to = await partnerOf(userId);
  const id = await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:exchange', 0))`);
    if ((await available(tx, userId, give)) < 1) throw new ApiError("conflict", "そのパーツは、ダブっている分がないので交換に出せません");
    if ((await available(tx, to, want)) < 1) throw new ApiError("conflict", "相手がそのパーツを交換に出せる状態ではありません");
    const r = await tx.query<{ id: string }>(`insert into public.gacha_exchanges (from_user, to_user, give_part, want_part) values ($1,$2,$3,$4) returning id`, [userId, to, give, want]);
    return r[0].id;
  });
  void notifyUsers([to], "points", { title: "パーツ交換のお願い", body: "ガチャの交換リクエストが届きました", url: "/gacha/exchange", tag: "gacha-exchange" });
  return id;
}

async function resolve(userId: string, id: string, action: "accept" | "decline" | "cancel") {
  idOf(id, "交換");
  return withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:exchange', 0))`);
    const ex = (await tx.query<Ex>(`select * from public.gacha_exchanges where id=$1 for update`, [id]))[0];
    if (!ex || (ex.from_user !== userId && ex.to_user !== userId)) throw new ApiError("not_found", "交換が見つかりません");
    if (ex.status !== "pending") throw new ApiError("conflict", "この交換は、もう終わっています");
    if (action === "accept") {
      if (ex.to_user !== userId) throw new ApiError("forbidden", "承認できるのは、お願いされた側だけです");
      // 申請ぶんの押さえを除いても、お互い2個以上持っていること（手元に1個残る）
      if ((await available(tx, ex.from_user, ex.give_part, ex.id)) < 1 || (await available(tx, ex.to_user, ex.want_part, ex.id)) < 1)
        throw new ApiError("conflict", "パーツの数が変わったため、この交換は成立できません。申請を取り消してください");
      const mv = async (uid: string, part: string, d: number) => {
        await tx.query(`insert into public.gacha_items (user_id, part_id, count) values ($1,$2,1) on conflict (user_id, part_id) do update set count = public.gacha_items.count + ($3)`, [uid, part, d]);
      };
      await mv(ex.from_user, ex.give_part, -1); await mv(ex.to_user, ex.give_part, +1);
      await mv(ex.to_user, ex.want_part, -1); await mv(ex.from_user, ex.want_part, +1);
    } else if (action === "cancel" && ex.from_user !== userId) {
      throw new ApiError("forbidden", "取り消せるのは、申請した側だけです。断るときは「ことわる」を使ってください");
    } else if (action === "decline" && ex.to_user !== userId) {
      throw new ApiError("forbidden", "断れるのは、お願いされた側だけです");
    }
    const status = action === "accept" ? "completed" : action === "decline" ? "declined" : "cancelled";
    await tx.query(`update public.gacha_exchanges set status=$2, resolved_at=now() where id=$1`, [id, status]);
    return { otherUser: ex.from_user === userId ? ex.to_user : ex.from_user };
  });
}
export const acceptExchange = (u: string, id: string) => resolve(u, id, "accept");
export const declineExchange = (u: string, id: string) => resolve(u, id, "decline");
export const cancelExchange = (u: string, id: string) => resolve(u, id, "cancel");

export async function incomingExchangeCount(userId: string): Promise<number> {
  return (await query<{ n: number }>(`select count(*)::int as n from public.gacha_exchanges where to_user=$1 and status='pending'`, [userId]))[0].n;
}

/** 直近3日のSECRET獲得（二人のホームに出す） */
export async function recentSecrets(now = new Date()) {
  const rows = await query<{ nickname: string; part_name: string; created_at: Date }>(
    `select u.nickname, p.name as part_name, n.created_at from public.gacha_secret_notices n
       join public.users u on u.id = n.user_id join public.gacha_parts p on p.id = n.part_id
      where n.created_at > $1::timestamptz - interval '3 days' order by n.created_at desc limit 5`, [now]);
  return rows.map((r) => ({ nickname: r.nickname, partName: r.part_name, at: r.created_at.toISOString() }));
}
