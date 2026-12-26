import { addDays, jstToday } from "../../lib/date";
import {
  DEFAULT_EQUIPMENT, EXPRESSIONS, MAX_OUTFIT_NAME, applyFace, STARTER_THEME, layerList, normalizeEquipment, validateEquipment,
  type Equipment, type ExprKey, type FaceSet, type PartLite,
} from "../../lib/gacha/avatar";
import type { Category, Rarity } from "../../lib/gacha/engine";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import type { Layer, Placement } from "../../lib/gacha/avatar";
import { DEFAULT_MOTION_DAYS, MOTION_STEPS, motionDaysValid, motionTier, type MotionDays } from "../../lib/gacha/behavior";
import { ensureSeed, getSettings, rescueStatus } from "./service";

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

type PartRow = { id: string; theme_id: string; name: string; description: string | null; category: Category; rarity: Rarity; image_path: string | null; layer_order: number; in_pool: boolean; px: number | null; py: number | null; pw: number | null; ph: number | null; prot: number | null; aura_solo: boolean };
export type PartView = { id: string; themeId: string; name: string; description: string | null; category: Category; rarity: Rarity; imagePath: string | null; placement: Placement | null; solo: boolean };
const pv = (r: PartRow): PartView => ({ id: r.id, themeId: r.theme_id, name: r.name, description: r.description, category: r.category, rarity: r.rarity, imagePath: r.image_path, solo: r.aura_solo, placement: r.px === null || r.py === null || r.pw === null || r.ph === null ? null : { x: r.px, y: r.py, w: r.pw, h: r.ph, rot: r.prot ?? 0 } });
const SEL = `id, theme_id, name, description, category, rarity, image_path, layer_order, in_pool, px, py, pw, ph, prot, aura_solo`;

export async function allParts(q: Pick<Tx, "query"> = { query }): Promise<Map<string, PartView>> {
  return new Map((await q.query<PartRow>(`select ${SEL} from public.gacha_parts`)).map((r) => [r.id, pv(r)]));
}
/** 持っている数（初期パーツは全員1個） */
async function ownedCounts(q: Pick<Tx, "query">, userId: string): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const r of await q.query<{ id: string }>(`select id from public.gacha_parts where theme_id = $1`, [STARTER_THEME])) m.set(r.id, 1);
  for (const r of await q.query<{ part_id: string; count: number }>(`select part_id, count from public.gacha_items where user_id=$1`, [userId])) m.set(r.part_id, r.count);
  return m;
}

// ---------- アバター ----------
/** 初期装備：管理画面で決めたもの。決まっていない・消えたパーツを含む場合は、組み込みの4点 */
export async function defaultEquipment(q: Pick<Tx, "query">): Promise<Equipment> {
  const r = await q.query<{ default_items: unknown }>(`select default_items from public.gacha_settings`);
  const v = r[0]?.default_items;
  if (!Array.isArray(v)) return DEFAULT_EQUIPMENT;   // 管理画面で決めていなければ、組み込みの4点
  const ids = v.filter((x): x is string => typeof x === "string");
  const ok = await q.query<{ id: string }>(`select id from public.gacha_parts where theme_id = $1 and id = any($2)`, [STARTER_THEME, ids]);
  const have = new Set(ok.map((x) => x.id));
  return { items: ids.filter((id) => have.has(id)) };
}
export async function loadEquipment(q: Pick<Tx, "query">, userId: string) {
  const r = await q.query<{ name: string | null; equipment: unknown }>(`select name, equipment from public.gacha_avatars where user_id=$1`, [userId]);
  return { name: r[0]?.name ?? null, equipment: r[0] ? normalizeEquipment(r[0].equipment) : await defaultEquipment(q) };
}

// motion と rescue は、本人の分だけ返す。相手の分は、相手に見せない（内部の仕組みなので）
export type AvatarView = { userId: string; nickname: string; avatarName: string | null; streak: number; layers: Layer[]; faces: Partial<Record<ExprKey, Layer[]>>; isMe: boolean; motion?: number; rescue?: { strokes: number; target: number } | null };

const MOTION_KEY = "motion_days";
/** 連続ログイン何日で、どの動きが増えるか（管理者が決める。決めていなければ、もとの日数） */
export async function getMotionDays(): Promise<MotionDays> {
  const r = await query<{ value: string }>(`select value from public.points_meta where key = $1`, [MOTION_KEY]);
  try { const d = r[0] ? (JSON.parse(r[0].value) as MotionDays) : null; if (d && motionDaysValid(d)) return Object.fromEntries(MOTION_STEPS.map((m) => [m.key, d[m.key]])) as MotionDays; } catch { /* 壊れていたら、もとの日数 */ }
  return DEFAULT_MOTION_DAYS;
}
export async function putMotionDays(d: MotionDays): Promise<MotionDays> {
  if (!motionDaysValid(d)) throw new ApiError("bad_request", "日数は、上から順に、だんだん大きい整数（1〜10000）にしてください");
  const v = Object.fromEntries(MOTION_STEPS.map((m) => [m.key, d[m.key]])) as MotionDays;
  await query(`insert into public.points_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [MOTION_KEY, JSON.stringify(v)]);
  return v;
}

export async function getAvatars(userId: string, now = new Date()): Promise<{ avatars: AvatarView[] }> {
  await ensureStarter();
  const parts = await allParts();
  const today = jstToday(now);
  const exprs = await loadExpressions();
  const motionDays = await getMotionDays();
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
      faces: Object.fromEntries(exprs.map((x) => [x.key, layerList(applyFace(a.equipment, x.face, (id) => parts.get(id)), (id) => parts.get(id))])),
      ...(me ? { motion: motionTier(streak, motionDays), rescue: await rescueStatus({ query }, u.id, now) } : {}),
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
  const dr = (await query<{ items: string[]; base: string[] }>(`select items, base from public.gacha_dress_drafts where user_id=$1`, [userId]))[0];
  return {
    avatarName: cur.name,
    equipment: cur.equipment,
    draft: dr ? { items: dr.items, base: dr.base } : null,
    defaultEquipment: await defaultEquipment({ query }),
    owned,
    outfits: outfits.map((o) => ({ id: o.id, name: o.name, equipment: normalizeEquipment(o.equipment) })),
  };
}

async function check(tx: Pick<Tx, "query">, userId: string, eq: Equipment) {
  const parts = await allParts(tx);
  const counts = await ownedCounts(tx, userId);
  const err = validateEquipment(eq, (id): PartLite | undefined => parts.get(id), (id) => counts.has(id));
  if (err) throw new ApiError("bad_request", err);
  // 交換中のアイテムは装備できない（手元に、交換で押さえられていない分が1個必要）
  const res = await reservedCounts(tx, userId);
  for (const id of new Set<string>(eq.items)) {
    if ((counts.get(id) ?? 0) - (res.get(id) ?? 0) < 1) throw new ApiError("conflict", `「${parts.get(id)?.name ?? id}」は交換中なので、装備できません`);
  }
}

/** 自分のアバターだけを保存する。相手のものは、この関数では触れない */
export async function saveAvatar(userId: string, input: { equipment?: unknown; name?: string | null }): Promise<{ equipment: Equipment; avatarName: string | null }> {
  await ensureStarter();
  return withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:exchange', 0))`);   // 交換・売却と同時に走らない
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
    if ((e as { code?: string }).code === "23505") throw new ApiError("conflict", "同じ名前のコーデがあります。別の名前にしてください");
    throw e;
  }
}
export async function renameOutfit(userId: string, id: string, name: string) {
  if (name.trim().length < 1 || name.trim().length > MAX_OUTFIT_NAME) throw new ApiError("bad_request", `コーデ名は1〜${MAX_OUTFIT_NAME}文字にしてください`);
  let r: unknown[];
  try { r = await query(`update public.gacha_outfits set name=$3 where id=$1 and user_id=$2 returning id`, [idOf(id, "コーデ"), userId, name.trim()]); }
  catch (e) { if ((e as { code?: string }).code === "23505") throw new ApiError("conflict", "同じ名前のコーデがあります。別の名前にしてください"); throw e; }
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
  const hold = await holdings({ query }, userId);
  const sale = (await getSettings()).salePrices;
  return {
    themes: themes.map((t) => ({ id: t.id, name: t.name, kind: t.kind, ended: t.ends_at !== null && t.ends_at <= now })),
    parts: parts.map((p) => { const h = hold.get(p.id); return { ...p, count: counts.get(p.id) ?? 0, equipped: h?.equipped ?? 0, reserved: h?.reserved ?? 0, free: h?.free ?? 0, price: sale[p.rarity] }; }),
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

// ---------- 持ち物の状態（交換・売却・装備で共通） ----------
export type Holding = { have: number; equipped: number; reserved: number; free: number };

/** 交換中で押さえられている数（自分が渡す側として出している分） */
export async function reservedCounts(q: Pick<Tx, "query">, userId: string, exceptId?: string): Promise<Map<string, number>> {
  const rows = await q.query<{ part_id: string; n: number }>(
    `select i.part_id, sum(i.qty)::int as n from public.gacha_exchange_items i join public.gacha_exchanges e on e.id = i.exchange_id
      where e.status = 'pending' and ($2::uuid is null or e.id <> $2)
        and ((i.side = 'give' and e.from_user = $1) or (i.side = 'want' and e.to_user = $1)) group by i.part_id`, [userId, exceptId ?? null]);
  return new Map(rows.map((r) => [r.part_id, r.n]));
}

/** 持っているアイテムごとの「持っている数・装備中・交換中・自由に使える数」。初期パーツは含めない（売れない・交換できない） */
export async function holdings(q: Pick<Tx, "query">, userId: string, exceptId?: string): Promise<Map<string, Holding>> {
  const have = await q.query<{ part_id: string; count: number }>(`select part_id, count from public.gacha_items where user_id=$1`, [userId]);
  const eq = (await loadEquipment(q, userId)).equipment;
  const worn = new Set<string>(eq.items);
  const res = await reservedCounts(q, userId, exceptId);
  const m = new Map<string, Holding>();
  for (const r of have) {
    const equipped = worn.has(r.part_id) ? 1 : 0, reserved = res.get(r.part_id) ?? 0;
    m.set(r.part_id, { have: r.count, equipped, reserved, free: Math.max(0, r.count - equipped - reserved) });
  }
  return m;
}

export async function incomingExchangeCount(userId: string): Promise<number> {
  return (await query<{ n: number }>(`select count(*)::int as n from public.gacha_exchanges where to_user=$1 and status='pending'`, [userId]))[0].n;
}

/** 直近3日のSECRET獲得（二人のホームに出す） */
export async function recentSecrets(now = new Date()) {
  const rows = await query<{ nickname: string; part_name: string; created_at: Date }>(
    `select u.nickname, p.name as part_name, n.created_at from public.gacha_secret_notices n
       join public.users u on u.id = n.user_id join public.gacha_parts p on p.id = n.part_id
      where n.created_at > $1::timestamptz - interval '24 hours' order by n.created_at desc limit 5`, [now]);
  return rows.map((r) => ({ nickname: r.nickname, partName: r.part_name, at: r.created_at.toISOString() }));
}

/** 着せ替えの途中の下書き（本人の分だけ）。保存済みの装備ではない */
export async function putDraft(userId: string, items: string[], base: string[]) {
  await query(
    `insert into public.gacha_dress_drafts (user_id, items, base) values ($1,$2,$3)
     on conflict (user_id) do update set items = excluded.items, base = excluded.base, updated_at = now()`,
    [userId, JSON.stringify(items), JSON.stringify(base)]);
}
export async function clearDraft(userId: string) { await query(`delete from public.gacha_dress_drafts where user_id=$1`, [userId]); }

// ---------- 表情セット ----------
export async function loadExpressions(q: Pick<Tx, "query"> = { query }): Promise<{ key: ExprKey; face: FaceSet }[]> {
  const rows = await q.query<{ key: ExprKey; eyes_part: string | null; brow_part: string | null; cheek_part: string | null; mouth_part: string | null }>(`select key, eyes_part, brow_part, cheek_part, mouth_part from public.gacha_expressions`);
  const out: { key: ExprKey; face: FaceSet }[] = [];
  for (const e of EXPRESSIONS) {
    const r = rows.find((x) => x.key === e.key);
    if (!r) continue;
    const face: FaceSet = { eyes: r.eyes_part, brow: r.brow_part, cheek: r.cheek_part, mouth: r.mouth_part };
    if (Object.values(face).some(Boolean)) out.push({ key: e.key, face });
  }
  return out;
}
