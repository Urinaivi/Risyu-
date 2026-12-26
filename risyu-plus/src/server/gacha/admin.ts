import { randomBytes } from "node:crypto";
import { addDays, jstToday } from "../../lib/date";
import { RARITIES, ratesValid, type Rarity, type Rates } from "../../lib/gacha/engine";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { EXPRESSIONS, FACE_CATS, STARTER_THEME, validateEquipment, type ExprKey } from "../../lib/gacha/avatar";
import { allParts, defaultEquipment, ensureStarter, loadExpressions } from "./avatar";
import { QUEST_KINDS, ensureQuestDay, getRates, getSettings, putSettings, type QuestKind, type Settings } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nf = (what: string) => new ApiError("not_found", `${what}が見つかりません`);
const IMG_URL = /^\/api\/gacha\/images\/[0-9a-f-]{36}$/;

// ---------- 画像 ----------
export const IMAGE_MAX_BYTES = 1_500_000;
export const THEME_IMAGE_MAX_BYTES = 280_000;
export async function saveImage(mime: "image/jpeg" | "image/png" | "image/gif", base64: string, kind: "part" | "theme"): Promise<string> {
  const buf = Buffer.from(base64, "base64");
  const max = kind === "part" ? IMAGE_MAX_BYTES : THEME_IMAGE_MAX_BYTES;
  if (buf.length > max) throw new ApiError("bad_request", `画像が大きすぎます（${kind === "part" ? "1.5MB" : "280KB"}まで）`);
  const png = buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47;
  const jpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
  const gif = buf.length > 10 && buf.subarray(0, 4).toString("latin1") === "GIF8";
  if ((mime === "image/png" && !png) || (mime === "image/jpeg" && !jpg) || (mime === "image/gif" && !gif)) throw new ApiError("bad_request", "画像の形式が正しくありません");
  if (kind === "part" && !png && !gif) throw new ApiError("bad_request", "パーツの絵は、透過PNGかGIFにしてください");
  if (kind === "theme" && gif) throw new ApiError("bad_request", "テーマの画像はPNGかJPEGにしてください");
  const total = (await query<{ n: number }>(`select count(*)::int as n from public.gacha_images`))[0].n;
  if (total >= 800) throw new ApiError("conflict", "保存できる画像の数がいっぱいです。使っていない画像を整理してください");
  const r = await query<{ id: string }>(`insert into public.gacha_images (mime, data) values ($1,$2) returning id`, [mime, base64]);
  return `/api/gacha/images/${r[0].id}`;
}
export async function loadImage(id: string) {
  if (!UUID.test(id)) throw nf("画像");
  const r = await query<{ mime: string; data: string }>(`select mime, data from public.gacha_images where id=$1`, [id]);
  if (r.length === 0) throw nf("画像");
  return r[0];
}
const imagePathOk = (p: string | null | undefined) => p == null || p === "" || IMG_URL.test(p) || /^\/gacha\/parts\/[a-z0-9-]+\.png$/.test(p);

// ---------- 一覧 ----------
export async function adminOverview() {
  await ensureStarter();
  const themes = await query<{ id: string; name: string; description: string | null; kind: string; image_path: string | null; starts_at: Date; ends_at: Date | null; sort_order: number; published: boolean }>(
    `select * from public.gacha_themes where id <> 'starter' order by sort_order, id`);
  const parts = await query<{ id: string; theme_id: string; name: string; description: string | null; category: string; rarity: string; image_path: string | null; in_pool: boolean; px: number | null; py: number | null; pw: number | null; ph: number | null; prot: number | null; aura_solo: boolean; owned: number }>(
    `select p.id, p.theme_id, p.name, p.description, p.category, p.rarity, p.image_path, p.in_pool, p.px, p.py, p.pw, p.ph, p.prot, p.aura_solo,
            (select coalesce(sum(i.count),0)::int from public.gacha_items i where i.part_id = p.id) as owned
       from public.gacha_parts p order by (p.theme_id = 'starter') desc, p.theme_id, p.sort_order, p.id`);
  const events = await query<{ id: string; name: string; on_date: string; days: number; tickets: number; recurring: boolean; target_user: string | null; enabled: boolean }>(
    `select id, name, to_char(on_date,'YYYY-MM-DD') as on_date, days, tickets, recurring, target_user, enabled from public.gacha_events order by on_date, created_at`);
  const users = await query<{ id: string; nickname: string }>(`select id, nickname from public.users order by role`);
  await ensureQuestDay(jstToday());   // 最初の一覧を入れておく
  const quests = await query<{ id: string; label: string; kind: string; reward: number | null; enabled: boolean }>(`select id, label, kind, reward, enabled from public.gacha_quest_defs order by sort_order, id`);
  const defaultItems = (await defaultEquipment({ query })).items;
  const expr = await loadExpressions();
  return {
    defaultItems,
    expressions: EXPRESSIONS.map((e) => ({ key: e.key, label: e.label, face: expr.find((x) => x.key === e.key)?.face ?? {} })),
    quests: quests.map((q) => ({ id: q.id, label: q.label, kind: q.kind, reward: q.reward, enabled: q.enabled })),
    questKinds: QUEST_KINDS,
    themes: themes.map((t) => ({ id: t.id, name: t.name, description: t.description, kind: t.kind, imagePath: t.image_path, startsAt: t.starts_at.toISOString(), endsAt: t.ends_at?.toISOString() ?? null, sortOrder: t.sort_order, published: t.published })),
    parts: parts.map((p) => ({ id: p.id, themeId: p.theme_id, name: p.name, description: p.description, category: p.category, rarity: p.rarity, imagePath: p.image_path, inPool: p.in_pool, auraSolo: p.aura_solo, placement: p.px == null ? null : { x: p.px, y: p.py, w: p.pw, h: p.ph, rot: p.prot }, owned: p.owned })),
    rates: await getRates(),
    settings: await getSettings(),
    events: events.map((e) => ({ id: e.id, name: e.name, onDate: e.on_date, days: e.days, tickets: e.tickets, recurring: e.recurring, targetUser: e.target_user, enabled: e.enabled })),
    users,
  };
}

// ---------- テーマ ----------
export type ThemeInput = { name: string; description?: string | null; kind: "event" | "permanent"; imagePath?: string | null; startsAt: string; endsAt?: string | null; sortOrder?: number; published?: boolean };
function themeArgs(i: ThemeInput) {
  if (!imagePathOk(i.imagePath)) throw new ApiError("bad_request", "画像の指定が正しくありません");
  const s = new Date(i.startsAt), e = i.endsAt ? new Date(i.endsAt) : null;
  if (isNaN(s.getTime()) || (e && isNaN(e.getTime()))) throw new ApiError("bad_request", "日時が正しくありません");
  if (e && e <= s) throw new ApiError("bad_request", "終了日時は開始日時より後にしてください");
  if (i.kind === "event" && !e) throw new ApiError("bad_request", "イベントのガチャには、終了日時を入れてください");
  if (i.kind === "permanent" && e) throw new ApiError("bad_request", "常設のガチャに終了日時は付けられません");
  return [i.name.trim(), i.description?.trim() || null, i.kind, i.imagePath || null, s, e, i.sortOrder ?? 0, i.published ?? false];
}
export async function createTheme(i: ThemeInput): Promise<string> {
  await ensureStarter();
  const id = "t-" + randomBytes(5).toString("hex");
  await query(`insert into public.gacha_themes (name,description,kind,image_path,starts_at,ends_at,sort_order,published,id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [...themeArgs(i), id]);
  return id;
}
export async function updateTheme(id: string, i: ThemeInput) {
  if (id === "starter") throw nf("テーマ");
  const r = await query(`update public.gacha_themes set name=$1,description=$2,kind=$3,image_path=$4,starts_at=$5,ends_at=$6,sort_order=$7,published=$8 where id=$9 returning id`, [...themeArgs(i), id]);
  if (r.length === 0) throw nf("テーマ");
}
/** 引かれたことがあるテーマは削除できない（履歴・図鑑・持っているパーツを残すため）。非公開にしてもらう */
export async function deleteTheme(id: string) {
  if (id === "starter") throw nf("テーマ");
  await withTx(async (tx) => {
    const used = await tx.query(`select 1 from public.gacha_draw_history where theme_id=$1 union all select 1 from public.gacha_items i join public.gacha_parts p on p.id=i.part_id where p.theme_id=$1 limit 1`, [id]);
    if (used.length > 0) throw new ApiError("conflict", "このテーマは引かれたことがあるので、削除できません。「非公開」にしてください");
    await tx.query(`delete from public.gacha_parts where theme_id=$1`, [id]);
    const r = await tx.query(`delete from public.gacha_themes where id=$1 returning id`, [id]);
    if (r.length === 0) throw nf("テーマ");
  });
}

// ---------- パーツ ----------
export type PartInput = { themeId: string; name: string; description?: string | null; category: string; rarity: Rarity; imagePath?: string | null; inPool?: boolean; auraSolo?: boolean; placement?: { x: number; y: number; w: number; h: number; rot: number } | null };
const LAYER: Record<string, number> = { back_hair: 10, cheek: 30, mouth: 40, eyes: 50, front_hair: 60, shoes: 65, onepiece: 70, top: 80, bottom: 90, acc: 110, brow: 52, aura: 1 };
function partArgs(i: PartInput) {
  if (!imagePathOk(i.imagePath)) throw new ApiError("bad_request", "画像の指定が正しくありません");
  if (!(i.category in LAYER)) throw new ApiError("bad_request", "カテゴリが正しくありません");
  return [i.themeId, i.name.trim(), i.description?.trim() || null, i.category, i.rarity, i.imagePath || null, LAYER[i.category], i.inPool ?? true, i.placement?.x ?? null, i.placement?.y ?? null, i.placement?.w ?? null, i.placement?.h ?? null, i.placement?.rot ?? null, i.category === "aura" ? (i.auraSolo ?? false) : false];
}
export async function createPart(i: PartInput): Promise<string> {
  const th = await query<{ id: string }>(`select id from public.gacha_themes where id=$1`, [i.themeId]);
  if (th.length === 0) throw nf("テーマ");
  const id = `${i.themeId}-${randomBytes(4).toString("hex")}`.slice(0, 60);
  if (i.themeId === STARTER_THEME) i = { ...i, rarity: "N", inPool: false };
  const n = (await query<{ n: number }>(`select coalesce(max(sort_order),0)+1 as n from public.gacha_parts where theme_id=$1`, [i.themeId]))[0].n;
  await query(`insert into public.gacha_parts (theme_id,name,description,category,rarity,image_path,layer_order,in_pool,px,py,pw,ph,prot,aura_solo,id,sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [...partArgs(i), id, n]);
  return id;
}
export async function updatePart(id: string, i: Omit<PartInput, "themeId">) {
  const cur = await query<{ theme_id: string }>(`select theme_id from public.gacha_parts where id=$1`, [id]);
  if (cur.length === 0) throw nf("パーツ");
  const inPool = cur[0].theme_id === 'starter' ? false : (i.inPool ?? true);
  await query(`update public.gacha_parts set name=$2,description=$3,category=$4,rarity=$5,image_path=$6,layer_order=$7,in_pool=$8,px=$9,py=$10,pw=$11,ph=$12,prot=$13,aura_solo=$14 where id=$1`, [id, ...partArgs({ ...i, inPool, themeId: cur[0].theme_id }).slice(1)]);
}
/** 誰かが持っている・引かれたことがあるパーツは削除できない。「出さない（排出対象から外す）」にしてもらう */
export async function deletePart(id: string) {
  await withTx(async (tx) => {
    const st = await tx.query<{ theme_id: string }>(`select theme_id from public.gacha_parts where id=$1`, [id]);
    if (st.length === 0) throw nf("パーツ");
    if (st[0].theme_id === STARTER_THEME) {
      // 初期パーツは、全員が持っている扱いなので、使われていても削除できる。初期装備・表情・着けている人・コーデ・下書きから外す
      const keep = (await defaultEquipment(tx)).items.filter((x) => x !== id);
      await tx.query(`update public.gacha_settings set default_items = $1`, [JSON.stringify(keep)]);
      await tx.query(
        `update public.gacha_expressions set
           eyes_part = case when eyes_part = $1 then null else eyes_part end, brow_part = case when brow_part = $1 then null else brow_part end,
           cheek_part = case when cheek_part = $1 then null else cheek_part end, mouth_part = case when mouth_part = $1 then null else mouth_part end`, [id]);
      const strip = `jsonb_set(equipment, '{items}', coalesce((select jsonb_agg(e) from jsonb_array_elements(equipment->'items') e where e <> to_jsonb($1::text)), '[]'::jsonb))`;
      for (const t of ["gacha_avatars", "gacha_outfits"])
        await tx.query(`update public.${t} set equipment = ${strip} where equipment ? 'items' and equipment::text like $2`, [id, `%"${id}"%`]);
      await tx.query(`delete from public.gacha_dress_drafts where items::text like $1 or base::text like $1`, [`%"${id}"%`]);
    } else {
      const used = await tx.query(`select 1 from public.gacha_items where part_id=$1 union all select 1 from public.gacha_draw_history where part_id=$1 union all select 1 from public.gacha_exchange_items where part_id=$1 union all select 1 from public.gacha_sales where part_id=$1 union all select 1 from public.gacha_secret_notices where part_id=$1 union all select 1 from public.gacha_expressions where $1 in (eyes_part, brow_part, cheek_part, mouth_part) limit 1`, [id]);
      if (used.length > 0) throw new ApiError("conflict", "このパーツは持っている人・引かれた記録・表情で使われているので、削除できません。「排出する」をオフにしてください");
    }
    const r = await tx.query(`delete from public.gacha_parts where id=$1 returning id`, [id]);
    if (r.length === 0) throw nf("パーツ");
  });
}

// ---------- 確率 ----------
export async function putRates(rates: Omit<Rates, "pity"> & { pity?: Rates["pity"] }) {
  if (!ratesValid(rates.normal) || !ratesValid(rates.guaranteed) || (rates.pity && !ratesValid(rates.pity))) throw new ApiError("bad_request", "確率の合計が100％になるように入力してください");
  await withTx(async (tx) => {
    for (const slot of ["normal", "guaranteed", "pity"] as const) {
      const t = rates[slot]; if (!t) continue;
      for (const r of RARITIES)
        await tx.query(`insert into public.gacha_rates (slot, rarity, percent) values ($1,$2,$3) on conflict (slot, rarity) do update set percent = excluded.percent`, [slot, r, t[r]]);
    }
  });
}

export { putSettings };
export type { Settings };

// ---------- イベント・記念日・誕生日のプレゼント ----------
export type EventInput = { name: string; onDate: string; days: number; tickets: number; recurring: boolean; targetUser?: string | null; enabled?: boolean };
async function checkTarget(t: string | null | undefined) {
  if (!t) return null;
  if ((await query(`select 1 from public.users where id=$1`, [t])).length === 0) throw new ApiError("bad_request", "対象の人が正しくありません");
  return t;
}
export async function createEvent(i: EventInput): Promise<string> {
  const r = await query<{ id: string }>(`insert into public.gacha_events (name,on_date,days,tickets,recurring,target_user,enabled) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [i.name.trim(), i.onDate, i.days, i.tickets, i.recurring, await checkTarget(i.targetUser), i.enabled ?? true]);
  return r[0].id;
}
export async function updateEvent(id: string, i: EventInput) {
  if (!UUID.test(id)) throw nf("イベント");
  const r = await query(`update public.gacha_events set name=$2,on_date=$3,days=$4,tickets=$5,recurring=$6,target_user=$7,enabled=$8 where id=$1 returning id`,
    [id, i.name.trim(), i.onDate, i.days, i.tickets, i.recurring, await checkTarget(i.targetUser), i.enabled ?? true]);
  if (r.length === 0) throw nf("イベント");
}
export async function deleteEvent(id: string) {
  if (!UUID.test(id)) throw nf("イベント");
  const r = await query(`delete from public.gacha_events where id=$1 returning id`, [id]);
  if (r.length === 0) throw nf("イベント");
}

type Ev = { id: string; name: string; on_date: string; days: number; tickets: number; recurring: boolean; target_user: string | null };
/** 今日が受け取れる期間なら、その「回」の印（毎年くりかえすものは年ごと）を返す */
export function activeKey(e: { onDate: string; days: number; recurring: boolean }, today: string): string | null {
  const years = e.recurring ? [Number(today.slice(0, 4)) - 1, Number(today.slice(0, 4))] : [Number(e.onDate.slice(0, 4))];
  for (const y of years) {
    const start = e.recurring ? `${y}${e.onDate.slice(4)}` : e.onDate;
    const s = new Date(`${start}T00:00:00Z`);
    const startStr = s.toISOString().slice(0, 10);
    if (today >= startStr && today <= addDays(startStr, e.days - 1)) return String(y);
  }
  return null;
}
export async function availableEvents(q: Pick<Tx, "query">, userId: string, now = new Date()) {
  const today = jstToday(now);
  const rows = await q.query<Ev>(`select id, name, to_char(on_date,'YYYY-MM-DD') as on_date, days, tickets, recurring, target_user from public.gacha_events where enabled and (target_user is null or target_user=$1)`, [userId]);
  const out: { id: string; name: string; tickets: number; key: string }[] = [];
  for (const e of rows) {
    const key = activeKey({ onDate: e.on_date, days: e.days, recurring: e.recurring }, today);
    if (!key) continue;
    if ((await q.query(`select 1 from public.gacha_ledger where user_id=$1 and ref=$2`, [userId, `event:${e.id}:${key}`])).length > 0) continue;
    out.push({ id: e.id, name: e.name, tickets: e.tickets, key });
  }
  return out;
}
export async function claimEvent(userId: string, id: string, now = new Date()): Promise<{ tickets: number; balance: number }> {
  if (!UUID.test(id)) throw nf("イベント");
  return withTx(async (tx) => {
    await tx.query(`insert into public.gacha_wallets (user_id) values ($1) on conflict do nothing`, [userId]);
    const w = (await tx.query<{ tickets: number }>(`select tickets from public.gacha_wallets where user_id=$1 for update`, [userId]))[0];
    const ev = (await availableEvents(tx, userId, now)).find((e) => e.id === id);
    if (!ev) throw new ApiError("conflict", "このプレゼントは、いま受け取れません（期間外か、受け取り済みです）");
    const bal = w.tickets + ev.tickets;
    const ins = await tx.query(`insert into public.gacha_ledger (user_id, delta, balance_after, reason, ref) values ($1,$2,$3,'event',$4) on conflict do nothing returning id`, [userId, ev.tickets, bal, `event:${ev.id}:${ev.key}`]);
    if (ins.length === 0) throw new ApiError("conflict", "このプレゼントは、もう受け取っています");
    await tx.query(`update public.gacha_wallets set tickets=$2, updated_at=now() where user_id=$1`, [userId, bal]);
    return { tickets: ev.tickets, balance: bal };
  });
}

// ---------- クエストの一覧（管理） ----------
export type QuestInput = { label: string; kind: QuestKind; reward?: number | null; enabled?: boolean };
export async function createQuestDef(i: QuestInput): Promise<string> {
  const id = `q-${randomBytes(5).toString("hex")}`;
  const n = (await query<{ n: number }>(`select coalesce(max(sort_order),0)::int + 1 as n from public.gacha_quest_defs`))[0].n;
  await query(`insert into public.gacha_quest_defs (id,label,kind,reward,enabled,sort_order) values ($1,$2,$3,$4,$5,$6)`, [id, i.label.trim(), i.kind, i.reward ?? null, i.enabled ?? true, n]);
  return id;
}
export async function updateQuestDef(id: string, i: QuestInput) {
  const r = await query(`update public.gacha_quest_defs set label=$2, kind=$3, reward=$4, enabled=$5 where id=$1 returning id`, [id, i.label.trim(), i.kind, i.reward ?? null, i.enabled ?? true]);
  if (r.length === 0) throw nf("クエスト");
}
export async function deleteQuestDef(id: string) {
  const r = await query(`delete from public.gacha_quest_defs where id=$1 returning id`, [id]);
  if (r.length === 0) throw nf("クエスト");
}

// ---------- アバター管理：初期装備・表情セット ----------
/** 初期装備を決める（まだ自分のアバターを保存していない人の見た目。保存済みの人は変わらない） */
export async function putDefaultItems(items: string[]) {
  await ensureStarter();
  await withTx(async (tx) => {
    const parts = await allParts(tx);
    for (const id of items) if (parts.get(id)?.themeId !== STARTER_THEME) throw new ApiError("bad_request", "初期パーツだけを選べます");
    const err = validateEquipment({ items }, (id) => parts.get(id), () => true);
    if (err) throw new ApiError("bad_request", err);
    await tx.query(`update public.gacha_settings set default_items = $1`, [JSON.stringify(items)]);
  });
}
/** 表情セット：目・眉・ほっぺ・口。空（null）は「いま着けているもの」のまま */
export async function putExpression(key: string, face: Partial<Record<(typeof FACE_CATS)[number], string | null>>) {
  if (!EXPRESSIONS.some((e) => e.key === key)) throw nf("表情");
  const parts = await allParts();
  for (const c of FACE_CATS) {
    const id = face[c];
    if (id && parts.get(id)?.category !== c) throw new ApiError("bad_request", "パーツのカテゴリが合っていません");
  }
  await query(
    `insert into public.gacha_expressions (key, eyes_part, brow_part, cheek_part, mouth_part) values ($1,$2,$3,$4,$5)
     on conflict (key) do update set eyes_part=excluded.eyes_part, brow_part=excluded.brow_part, cheek_part=excluded.cheek_part, mouth_part=excluded.mouth_part, updated_at=now()`,
    [key as ExprKey, face.eyes || null, face.brow || null, face.cheek || null, face.mouth || null]);
}
