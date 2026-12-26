import { createHash, randomInt } from "node:crypto";
import { addDays, jstToday } from "../../lib/date";
import {
  DEFAULT_RATES, PITY_LIMIT, PRICE_SINGLE, PRICE_TEN, RARITIES, drawMany, ratesValid, secureRng,
  type Category, type Item, type Rarity, type Rates, type Rng,
} from "../../lib/gacha/engine";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { LAYER_ORDER, SEED_PART_TEMPLATE, SEED_THEMES } from "./seed";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HISTORY_LIMIT = 100;

// ---------- 設定（ログインボーナス・クエスト） ----------
export type Settings = {
  loginBase: number; loginStep: number;   // ログインボーナス＝ 基本 ＋ 連続日数が1日増えるごとの加算（上限なし・節目ボーナスなし）
  questReward: number; questAllBonus: number; salePrices: Record<Rarity, number>;
};
export const DEFAULT_SETTINGS: Settings = {
  loginBase: 50, loginStep: 5,
  questReward: 30, questAllBonus: 60, salePrices: { N: 5, R: 10, SR: 20, SSR: 50, SECRET: 100 },
};
type SettingsRow = { login_base: number; login_step: number; quest_reward: number; quest_all_bonus: number; sale_prices: Record<Rarity, number> };
const settingsOf = (r: SettingsRow): Settings => ({
  loginBase: r.login_base, loginStep: r.login_step,
  questReward: r.quest_reward, questAllBonus: r.quest_all_bonus, salePrices: r.sale_prices,
});

/** 最初に1回だけ、初期のテーマ・パーツ・確率・設定を入れる（あとで管理者が消しても入れ直さない） */
export async function ensureSeed(): Promise<void> {
  if ((await query(`select 1 from public.gacha_settings`)).length > 0) return;
  await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:seed', 0))`);
    if ((await tx.query(`select 1 from public.gacha_settings`)).length > 0) return;
    for (const t of SEED_THEMES) {
      await tx.query(
        `insert into public.gacha_themes (id,name,description,kind,starts_at,ends_at,sort_order,published) values ($1,$2,$3,$4,$5,$6,$7,true) on conflict do nothing`,
        [t.id, t.name, t.description, t.kind, t.starts, t.ends, t.sort],
      );
      let i = 0;
      for (const p of SEED_PART_TEMPLATE) {
        await tx.query(
          `insert into public.gacha_parts (id,theme_id,name,category,rarity,image_path,layer_order,sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`,
          [`${t.id}-${i}`, t.id, p.name, p.category, p.rarity, `/gacha/parts/${t.id}-${i}.png`, LAYER_ORDER[p.category], t.sort * 100 + i],
        );
        i++;
      }
    }
    for (const slot of ["normal", "guaranteed", "pity"] as const)
      for (const r of RARITIES)
        await tx.query(`insert into public.gacha_rates (slot, rarity, percent) values ($1,$2,$3) on conflict do nothing`, [slot, r, DEFAULT_RATES[slot][r]]);
    const s = DEFAULT_SETTINGS;
    await tx.query(
      `insert into public.gacha_settings (id, login_base, login_step, login_step_max, milestones, quest_reward, quest_all_bonus) values (true,$1,$2,365,'{}'::jsonb,$3,$4) on conflict do nothing`,
      [s.loginBase, s.loginStep, s.questReward, s.questAllBonus],
    );
  });
}

export async function getSettings(q: Pick<Tx, "query"> = { query }): Promise<Settings> {
  await ensureSeed();
  const r = await q.query<SettingsRow>(`select * from public.gacha_settings`);
  return settingsOf(r[0]);
}

export async function putSettings(s: Settings): Promise<Settings> {
  await ensureSeed();
  for (const r of RARITIES) if (!Number.isInteger(s.salePrices[r]) || s.salePrices[r] < 0 || s.salePrices[r] > 100000) throw new ApiError("bad_request", "売却価格は0〜100000の整数にしてください");
  const r = await query<SettingsRow>(
    `update public.gacha_settings set login_base=$1, login_step=$2, login_step_max=365, milestones='{}'::jsonb, quest_reward=$3, quest_all_bonus=$4, sale_prices=$5 returning *`,
    [s.loginBase, s.loginStep, s.questReward, s.questAllBonus, JSON.stringify(s.salePrices)],
  );
  return settingsOf(r[0]);
}

export async function getRates(q: Pick<Tx, "query"> = { query }): Promise<Rates> {
  const rows = await q.query<{ slot: "normal" | "guaranteed" | "pity"; rarity: Rarity; percent: string }>(`select slot, rarity, percent from public.gacha_rates`);
  const rates: Rates = JSON.parse(JSON.stringify(DEFAULT_RATES));
  for (const r of rows) rates[r.slot][r.rarity] = Number(r.percent);
  if (!ratesValid(rates.normal) || !ratesValid(rates.guaranteed) || !ratesValid(rates.pity)) return DEFAULT_RATES;
  return rates;
}

// ---------- 財布（チケット・天井） ----------
export async function lockWallet(tx: Tx, userId: string): Promise<{ tickets: number; pity: number }> {
  await tx.query(`insert into public.gacha_wallets (user_id) values ($1) on conflict do nothing`, [userId]);
  const r = await tx.query<{ tickets: number; pity: number }>(`select tickets, pity from public.gacha_wallets where user_id = $1 for update`, [userId]);
  return r[0];
}

/** チケットを増やす。ref が同じ付与は1回しか入らない（入ったら true） */
export async function grant(tx: Tx, userId: string, wallet: { tickets: number }, delta: number, reason: string, ref: string | null): Promise<boolean> {
  if (delta <= 0) return false;
  const bal = wallet.tickets + delta;
  const ins = await tx.query(
    `insert into public.gacha_ledger (user_id, delta, balance_after, reason, ref) values ($1,$2,$3,$4,$5) on conflict do nothing returning id`,
    [userId, delta, bal, reason, ref],
  );
  if (ins.length === 0) return false;
  wallet.tickets = bal;
  await tx.query(`update public.gacha_wallets set tickets = $2, updated_at = now() where user_id = $1`, [userId, bal]);
  return true;
}

// ---------- ログインボーナス ----------
export type LoginResult = { granted: boolean; streak: number; best: number; tickets: number; bonus: number; milestone: number; balance: number };

export async function claimLogin(userId: string, now = new Date()): Promise<LoginResult> {
  const st = await getSettings();
  const today = jstToday(now);
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const cur = (await tx.query<{ streak: number; best: number; last_date: string }>(
      `select streak, best, to_char(last_date,'YYYY-MM-DD') as last_date from public.gacha_login where user_id = $1`, [userId]))[0];
    if (cur && cur.last_date >= today) return { granted: false, streak: cur.streak, best: cur.best, tickets: 0, bonus: 0, milestone: 0, balance: w.tickets };
    const streak = cur && cur.last_date === addDays(today, -1) ? cur.streak + 1 : 1;   // 1日でも空くと1日目に戻る
    if (cur && cur.last_date < addDays(today, -1)) {
      // 途切れた日から3日以内の最初のログインなら、救済（撫でる）が使える。それ以降は使えない
      const brk = addDays(cur.last_date, 1);
      if (today <= addDays(brk, 3))
        await tx.query(
          `insert into public.gacha_rescue (user_id, prev_streak, break_day) values ($1,$2,$3)
           on conflict (user_id) do update set prev_streak = excluded.prev_streak, break_day = excluded.break_day, strokes = 0, day_strokes = 0, stroke_day = null, done = false`,
          [userId, cur.streak, brk]);
    }
    const best = Math.max(cur?.best ?? 0, streak);
    await tx.query(
      `insert into public.gacha_login (user_id, streak, best, last_date) values ($1,$2,$3,$4)
       on conflict (user_id) do update set streak = excluded.streak, best = excluded.best, last_date = excluded.last_date`,
      [userId, streak, best, today],
    );
    const base = st.loginBase + st.loginStep * (streak - 1);   // ログインし続ける限り、ずっと増える
    await grant(tx, userId, w, base, "login", `login:${today}`);
    return { granted: true, streak, best, tickets: base, bonus: 0, milestone: 0, balance: w.tickets };
  });
}

// ---------- デイリークエスト ----------
// 管理画面の一覧（gacha_quest_defs）から、毎日3個をランダムに選ぶ。選んだ内容はその日のぶんとして記録する。
export type QuestKind = "points" | "draw" | "write" | "money" | "stroke" | "wish" | "dress" | "outfit" | "exchange" | "unpaid";
export const STROKE_QUEST_TARGET = 10;   // 1日にこの回数なでたらクリア
export const QUEST_KINDS: { kind: QuestKind; label: string }[] = [
  { kind: "points", label: "今日のポイカツをクリアする" },
  { kind: "draw", label: "ガチャを1回以上引く" },
  { kind: "write", label: "お手紙かメモを1件書く" },
  { kind: "money", label: "お金の記録を1件つける" },
  { kind: "stroke", label: `自分のアバターをなでる（${STROKE_QUEST_TARGET}回）` },
  { kind: "wish", label: "ほしいものを1個登録する" },
  { kind: "dress", label: "お着替えする（着せ替えを保存）" },
  { kind: "outfit", label: "コーデを1個新しく作る" },
  { kind: "exchange", label: "1回交換する" },
  { kind: "unpaid", label: "未支払いを払う（支払い・相殺。未支払いがある人だけ）" },
];
export const QUESTS_PER_DAY = 3;
const DEFAULT_QUEST_DEFS: { id: string; label: string; kind: QuestKind }[] = [
  { id: "points", label: "今日のポイカツをクリアする", kind: "points" },
  { id: "draw", label: "ガチャを1回以上引く", kind: "draw" },
  { id: "write", label: "お手紙かメモを1件書く", kind: "write" },
  { id: "money", label: "お金の記録を1件つける", kind: "money" },
  { id: "stroke", label: "自分のアバターをなでる", kind: "stroke" },
  { id: "wish", label: "ほしいものを1個登録する", kind: "wish" },
  { id: "dress", label: "お着替えする", kind: "dress" },
  { id: "outfit", label: "コーデを1個新しく作る", kind: "outfit" },
  { id: "exchange", label: "1回交換する", kind: "exchange" },
  { id: "unpaid", label: "未支払いを払う", kind: "unpaid" },
];
const DAY_JST = (col: string) => `(${col} at time zone 'Asia/Tokyo')::date`;

async function questDone(q: Pick<Tx, "query">, userId: string, kind: QuestKind, today: string): Promise<boolean> {
  if (kind === "points")
    return (await q.query(`select 1 from public.points_daily_clears where user_id=$1 and day=$2 and cleared`, [userId, today])).length > 0;
  if (kind === "draw")
    return (await q.query(`select 1 from public.gacha_draw_requests where user_id=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0;
  if (kind === "stroke")
    return (await q.query(`select 1 from public.gacha_stroke_days where user_id=$1 and day=$2 and strokes >= $3`, [userId, today, STROKE_QUEST_TARGET])).length > 0;
  if (kind === "wish")
    return (await q.query(`select 1 from public.wish_items where owner_id=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0;
  if (kind === "dress")
    return (await q.query(`select 1 from public.gacha_avatars where user_id=$1 and ${DAY_JST("updated_at")}=$2`, [userId, today])).length > 0;
  if (kind === "outfit")
    return (await q.query(`select 1 from public.gacha_outfits where user_id=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0;
  if (kind === "exchange")
    return (await q.query(`select 1 from public.gacha_exchanges where status='completed' and (from_user=$1 or to_user=$1) and ${DAY_JST("resolved_at")}=$2 limit 1`, [userId, today])).length > 0;
  if (kind === "unpaid") {   // 自分が債務者の支払いを、今日記録した（相殺で払った場合も含む）
    if ((await q.query(`select 1 from public.payments p join public.debts d on d.id = p.debt_id where d.debtor_id=$1 and p.created_by=$1 and p.voided_at is null and ${DAY_JST("p.created_at")}=$2 limit 1`, [userId, today])).length > 0) return true;
    return (await q.query(
      `select 1 from public.offset_transactions o
         join public.offset_allocations a on a.offset_id = o.id
         join public.debts d on d.id = a.debt_id
        where o.executed_by=$1 and d.debtor_id=$1 and ${DAY_JST("o.executed_at")}=$2
          and not exists (select 1 from public.offset_reversals r where r.offset_id = o.id)
        limit 1`, [userId, today])).length > 0;
  }
  if (kind === "money")
    return (await q.query(`select 1 from public.payments where created_by=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0 ||
      (await q.query(`select 1 from public.debts where created_by=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0;   // 立て替え・ガソリン代などの記録も含む
  return (
    (await q.query(`select 1 from public.letters where sender_id=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0 ||
    (await q.query(`select 1 from public.calendar_memos where created_by=$1 and ${DAY_JST("created_at")}=$2 limit 1`, [userId, today])).length > 0
  );
}

/** 未支払いがある人か（「未支払いを払う」クエストは、ある人にだけ出す） */
async function hasUnpaid(q: Pick<Tx, "query">, userId: string): Promise<boolean> {
  return (await q.query(`select 1 from public.debts d where d.debtor_id=$1 and d.deleted_at is null and public.debt_remaining(d.id) > 0 limit 1`, [userId])).length > 0;
}
/** その人に見せるクエスト（未支払いが無い人には、「未支払いを払う」は出さない。今日すでに払った人には出す） */
async function questsFor(q: Pick<Tx, "query">, userId: string, today: string) {
  const days = await q.query<{ quest_id: string; label: string; kind: QuestKind; reward: number }>(`select quest_id, label, kind, reward from public.gacha_quest_days where day=$1 order by sort_order, quest_id`, [today]);
  const claimed = new Set((await q.query<{ quest: string }>(`select quest from public.gacha_quest_claims where user_id=$1 and day=$2`, [userId, today])).map((c) => c.quest));
  const out: typeof days = [];
  let unpaid: boolean | null = null;
  for (const d of days) {
    if (d.kind === "unpaid" && !claimed.has(d.quest_id) && !(await questDone(q, userId, "unpaid", today))) {
      unpaid ??= await hasUnpaid(q, userId);
      if (!unpaid) continue;
    }
    out.push(d);
  }
  // 「未払いを払う」が出ない人でも、毎日3つになるように、ほかのクエストで補う（人ごとに、日ごとに決まった選びかた。すでに受け取ったものは残す）
  if (out.length < QUESTS_PER_DAY || [...claimed].some((c) => !out.some((o) => o.quest_id === c))) {
    const taken = new Set(out.map((o) => o.quest_id));
    const st = await getSettings();
    const defs = await q.query<{ id: string; label: string; kind: QuestKind; reward: number | null }>(`select id, label, kind, reward from public.gacha_quest_defs where enabled and kind <> 'unpaid' order by sort_order, id`);
    const key = (id: string) => createHash("sha256").update(`${userId}:${today}:${id}`).digest("hex");
    const cand = defs.filter((d) => !taken.has(d.id)).sort((a, b) => (claimed.has(b.id) ? 1 : 0) - (claimed.has(a.id) ? 1 : 0) || key(a.id).localeCompare(key(b.id)));
    for (const d of cand) {
      if (out.length >= QUESTS_PER_DAY && !claimed.has(d.id)) break;
      out.push({ quest_id: d.id, label: d.label, kind: d.kind, reward: d.reward ?? st.questReward });
    }
  }
  return { days: out, claimed };
}

/** その日のクエストを決める（まだなら、一覧から3個ランダムに選んで記録する。二人とも同じ内容） */
export async function ensureQuestDay(day: string): Promise<void> {
  if ((await query(`select 1 from public.gacha_quest_days where day=$1 limit 1`, [day])).length > 0) return;
  await ensureSeed();
  const st = await getSettings();
  await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('gacha:quests', 0))`);
    if ((await tx.query(`select 1 from public.gacha_quest_days where day=$1 limit 1`, [day])).length > 0) return;
    const seeded = (await tx.query<{ s: boolean }>(`select quests_seeded as s from public.gacha_settings`))[0]?.s;
    if (!seeded) {
      for (const [i, d] of DEFAULT_QUEST_DEFS.entries())
        await tx.query(`insert into public.gacha_quest_defs (id,label,kind,sort_order) values ($1,$2,$3,$4) on conflict do nothing`, [d.id, d.label, d.kind, i]);
      await tx.query(`update public.gacha_settings set quests_seeded = true`);
    }
    const defs = await tx.query<{ id: string; label: string; kind: QuestKind; reward: number | null }>(`select id, label, kind, reward from public.gacha_quest_defs where enabled order by sort_order, id`);
    // すでに受け取った分（一覧を入れ替える前に受け取った分）は、先に入れておく
    const got = new Set((await tx.query<{ quest: string }>(`select distinct quest from public.gacha_quest_claims where day=$1`, [day])).map((r) => r.quest));
    const pool = defs.filter((d) => !got.has(d.id));
    const first = defs.filter((d) => got.has(d.id));
    while (first.length < QUESTS_PER_DAY && pool.length > 0) first.push(pool.splice(randomInt(pool.length), 1)[0]);
    for (const [i, d] of first.entries())
      await tx.query(`insert into public.gacha_quest_days (day, quest_id, label, kind, reward, sort_order) values ($1,$2,$3,$4,$5,$6) on conflict do nothing`, [day, d.id, d.label, d.kind, d.reward ?? st.questReward, i]);
  });
}

export type QuestStatus = { id: string; label: string; reward: number; done: boolean; claimed: boolean };
export async function questStatus(q: Pick<Tx, "query">, userId: string, today: string): Promise<{ quests: QuestStatus[]; allClaimed: boolean; allBonusGranted: boolean }> {
  await ensureQuestDay(today);
  const { days, claimed } = await questsFor(q, userId, today);
  const quests: QuestStatus[] = [];
  for (const d of days) quests.push({ id: d.quest_id, label: d.label, reward: d.reward, done: claimed.has(d.quest_id) || (await questDone(q, userId, d.kind, today)), claimed: claimed.has(d.quest_id) });
  const bonus = await q.query(`select 1 from public.gacha_ledger where user_id=$1 and ref=$2`, [userId, `quest-all:${today}`]);
  return { quests, allClaimed: quests.length > 0 && quests.every((x) => x.claimed), allBonusGranted: bonus.length > 0 };
}

export async function claimQuest(userId: string, quest: string, now = new Date()): Promise<{ reward: number; allBonus: number; balance: number }> {
  const st = await getSettings();
  const today = jstToday(now);
  await ensureQuestDay(today);
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const def = (await questsFor(tx, userId, today)).days.find((d) => d.quest_id === quest);
    if (!def) throw new ApiError("not_found", "このクエストは、今日のクエストにありません");
    if (!(await questDone(tx, userId, def.kind, today))) throw new ApiError("conflict", "まだクリアできていません");
    const ins = await tx.query(`insert into public.gacha_quest_claims (user_id, day, quest) values ($1,$2,$3) on conflict do nothing returning quest`, [userId, today, quest]);
    if (ins.length === 0) throw new ApiError("conflict", "今日はもう受け取っています");
    await grant(tx, userId, w, def.reward, "quest", `quest:${today}:${quest}`);
    let allBonus = 0;
    const mine = await questsFor(tx, userId, today);
    const total = mine.days.length;
    const n = mine.days.filter((d) => mine.claimed.has(d.quest_id)).length;
    if (total > 0 && n >= total && (await grant(tx, userId, w, st.questAllBonus, "quest_all", `quest-all:${today}`))) allBonus = st.questAllBonus;
    return { reward: def.reward, allBonus, balance: w.tickets };
  });
}

// ---------- テーマ一覧・ホーム ----------
export type ThemeView = {
  id: string; name: string; description: string | null; kind: "event" | "permanent"; imagePath: string | null;
  startsAt: string; endsAt: string | null; open: boolean; ended: boolean; owned: number; total: number;
};

export async function listThemes(userId: string, now = new Date()): Promise<ThemeView[]> {
  await ensureSeed();
  const rows = await query<{ id: string; name: string; description: string | null; kind: "event" | "permanent"; image_path: string | null; starts_at: Date; ends_at: Date | null; owned: number; total: number }>(
    `select t.id, t.name, t.description, t.kind, t.image_path, t.starts_at, t.ends_at,
            (select count(*)::int from public.gacha_items i join public.gacha_parts p on p.id = i.part_id where i.user_id = $1 and p.theme_id = t.id and p.in_pool) as owned,
            (select count(*)::int from public.gacha_parts p where p.theme_id = t.id and p.in_pool) as total
       from public.gacha_themes t where t.published and t.starts_at <= $2 order by t.sort_order, t.id`,
    [userId, now],
  );
  return rows.map((r) => {
    const ended = r.ends_at !== null && r.ends_at <= now;
    return {
      id: r.id, name: r.name, description: r.description, kind: r.kind, imagePath: r.image_path,
      startsAt: r.starts_at.toISOString(), endsAt: r.ends_at?.toISOString() ?? null, open: !ended, ended, owned: r.owned, total: r.total,
    };
  });
}

export async function getHome(userId: string, now = new Date()) {
  await ensureSeed();
  const today = jstToday(now);
  const w = await withTx(async (tx) => lockWallet(tx, userId));
  const login = (await query<{ streak: number; best: number; last_date: string }>(
    `select streak, best, to_char(last_date,'YYYY-MM-DD') as last_date from public.gacha_login where user_id=$1`, [userId]))[0];
  // 昨日までで途切れていたら、表示上の連続日数は0（今日の受け取りで1日目から）
  const streak = login && login.last_date >= addDays(today, -1) ? login.streak : 0;
  return {
    tickets: w.tickets,
    pity: w.pity,
    pityLimit: PITY_LIMIT,
    prices: { single: PRICE_SINGLE, ten: PRICE_TEN },
    streak,
    loggedInToday: login?.last_date === today,
    themes: await listThemes(userId, now),
    ...(await questStatus({ query }, userId, today)),
  };
}

// ---------- 抽選 ----------
export type PullView = {
  partId: string; name: string; category: Category; rarity: Rarity; imagePath: string | null; themeId: string;
  isNew: boolean; guarantee: "none" | "rplus" | "pity";
};
export type DrawResult = { requestId: string; themeId: string; count: 1 | 10; cost: number; at: string; pulls: PullView[]; balance: number; pity: number };

type PartRow = { id: string; theme_id: string; name: string; category: Category; rarity: Rarity; image_path: string | null };

export async function draw(userId: string, themeId: string, count: number, requestId: string, opts: { now?: Date; rng?: Rng } = {}): Promise<DrawResult> {
  if (!UUID.test(requestId)) throw new ApiError("bad_request", "リクエストの形式が正しくありません");
  if (count !== 1 && count !== 10) throw new ApiError("bad_request", "1回か10回を選んでください");
  await ensureSeed();
  const now = opts.now ?? new Date();
  const rng = opts.rng ?? secureRng;
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);   // ここで同じ人の同時操作が順番待ちになる
    const prev = await tx.query<{ result: DrawResult }>(`select result from public.gacha_draw_requests where user_id=$1 and request_id=$2`, [userId, requestId]);
    if (prev.length > 0) return prev[0].result;   // 再送：保存済みの結果を返す（二重消費・二重付与なし）
    const th = await tx.query(
      `select 1 from public.gacha_themes where id=$1 and published and starts_at <= $2 and (ends_at is null or ends_at > $2)`, [themeId, now]);
    if (th.length === 0) throw new ApiError("conflict", "このガチャは今は引けません");
    const cost = count === 10 ? PRICE_TEN : PRICE_SINGLE;
    if (w.tickets < cost) throw new ApiError("conflict", "チケットが足りません");
    const parts = await tx.query<PartRow>(`select id, theme_id, name, category, rarity, image_path from public.gacha_parts where theme_id=$1 and in_pool order by sort_order, id`, [themeId]);
    if (parts.length === 0) throw new ApiError("conflict", "このガチャには、まだ景品がありません");
    const byId = new Map(parts.map((p) => [p.id, p]));
    const items: Item[] = parts.map((p) => ({ id: p.id, themeId: p.theme_id, name: p.name, category: p.category, rarity: p.rarity }));
    const rates = await getRates(tx);
    const out = drawMany(items, rates, rng, count, w.pity);

    const owned = new Set((await tx.query<{ part_id: string }>(`select part_id from public.gacha_items where user_id=$1 and part_id = any($2)`, [userId, parts.map((p) => p.id)])).map((r) => r.part_id));
    const pulls: PullView[] = [];
    for (const p of out.pulls) {
      const part = byId.get(p.item.id)!;
      const isNew = !owned.has(part.id);
      owned.add(part.id);
      await tx.query(
        `insert into public.gacha_items (user_id, part_id, count) values ($1,$2,1) on conflict (user_id, part_id) do update set count = public.gacha_items.count + 1`, [userId, part.id]);
      await tx.query(
        `insert into public.gacha_draw_history (user_id, theme_id, part_id, rarity, guarantee, ssr_kind) values ($1,$2,$3,$4,$5,$6)`,
        [userId, themeId, part.id, part.rarity, p.guarantee, p.ssrKind]);
      if (part.rarity === "SECRET") await tx.query(`insert into public.gacha_secret_notices (user_id, part_id, created_at) values ($1,$2,$3)`, [userId, part.id, now]);
      pulls.push({ partId: part.id, name: part.name, category: part.category, rarity: part.rarity, imagePath: part.image_path, themeId, isNew, guarantee: p.guarantee });
    }
    // ダブっても自動ではチケットにしない（持っている個数が増えるだけ。売るのは本人が操作したとき）
    const afterSpend = w.tickets - cost;
    await tx.query(`insert into public.gacha_ledger (user_id, delta, balance_after, reason, ref) values ($1,$2,$3,$4,$5)`,
      [userId, -cost, afterSpend, count === 10 ? "draw_ten" : "draw_single", `draw:${requestId}`]);
    const balance = afterSpend;
    await tx.query(`update public.gacha_wallets set tickets=$2, pity=$3, updated_at=now() where user_id=$1`, [userId, balance, out.pityCount]);
    const result: DrawResult = { requestId, themeId, count, cost, at: now.toISOString(), pulls, balance, pity: out.pityCount };
    await tx.query(`insert into public.gacha_draw_requests (user_id, request_id, result, created_at) values ($1,$2,$3,$4)`, [userId, requestId, JSON.stringify(result), now]);
    await tx.query(`delete from public.gacha_draw_history where user_id=$1 and id not in (select id from public.gacha_draw_history where user_id=$1 order by id desc limit ${HISTORY_LIMIT})`, [userId]);
    return result;
  });
}

// ---------- 履歴・チケットの出入り ----------
export async function history(userId: string) {
  const rows = await query<{ at: Date; theme_id: string; theme_name: string; part_id: string; part_name: string; rarity: Rarity; guarantee: string; image_path: string | null }>(
    `select h.created_at as at, h.theme_id, t.name as theme_name, h.part_id, p.name as part_name, h.rarity, h.guarantee, p.image_path
       from public.gacha_draw_history h join public.gacha_themes t on t.id = h.theme_id join public.gacha_parts p on p.id = h.part_id
      where h.user_id = $1 order by h.id desc limit ${HISTORY_LIMIT}`, [userId]);
  return rows.map((r) => ({ at: r.at.toISOString(), themeId: r.theme_id, themeName: r.theme_name, partId: r.part_id, partName: r.part_name, rarity: r.rarity, guarantee: r.guarantee, imagePath: r.image_path }));
}

export async function ledger(userId: string, limit = 50) {
  const rows = await query<{ at: Date; delta: number; balance_after: number; reason: string }>(
    `select created_at as at, delta, balance_after, reason from public.gacha_ledger where user_id=$1 order by seq desc limit $2`, [userId, Math.min(Math.max(limit, 1), 200)]);
  return rows.map((r) => ({ at: r.at.toISOString(), delta: r.delta, balanceAfter: r.balance_after, reason: r.reason }));
}

/** 管理者による調整（りな）。理由は残らないので reason は 'admin' 固定、増減は履歴に入る */
export async function adminGrant(userId: string, delta: number): Promise<number> {
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw new ApiError("bad_request", "チケット数を確かめてください");
  await ensureSeed();
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const bal = w.tickets + delta;
    if (bal < 0) throw new ApiError("conflict", "残高がマイナスになってしまいます");
    await tx.query(`insert into public.gacha_ledger (user_id, delta, balance_after, reason) values ($1,$2,$3,'admin')`, [userId, delta, bal]);
    await tx.query(`update public.gacha_wallets set tickets=$2, updated_at=now() where user_id=$1`, [userId, bal]);
    return bal;
  });
}



// ---------- ログイン救済 ----------
export const RESCUE_TARGET = 100;
export const RESCUE_DAILY_MAX = 100;

/** 今、救済が使えるなら進み具合を返す（本人の分だけ） */
export async function rescueStatus(q: Pick<Tx, "query">, userId: string, now = new Date()): Promise<{ strokes: number; target: number } | null> {
  const today = jstToday(now);
  const r = (await q.query<{ strokes: number; break_day: string; done: boolean }>(
    `select strokes, to_char(break_day,'YYYY-MM-DD') as break_day, done from public.gacha_rescue where user_id=$1`, [userId]))[0];
  if (!r || r.done || today > addDays(r.break_day, 3)) return null;
  return { strokes: r.strokes, target: RESCUE_TARGET };
}

/** 撫でた回数を足す。1日100回まで。合計100回で、途切れる前の連続日数に今の日数を足して続けたことにする */
export async function addRescueStrokes(userId: string, n: number, now = new Date()): Promise<{ strokes: number; target: number; restored: boolean; streak?: number }> {
  if (!Number.isInteger(n) || n < 1 || n > RESCUE_DAILY_MAX) throw new ApiError("bad_request", "回数が正しくありません");
  const today = jstToday(now);
  return withTx(async (tx) => {
    await lockWallet(tx, userId);
    const r = (await tx.query<{ prev_streak: number; break_day: string; strokes: number; day_strokes: number; stroke_day: string | null; done: boolean }>(
      `select prev_streak, to_char(break_day,'YYYY-MM-DD') as break_day, strokes, day_strokes, to_char(stroke_day,'YYYY-MM-DD') as stroke_day, done from public.gacha_rescue where user_id=$1 for update`, [userId]))[0];
    if (!r || r.done || today > addDays(r.break_day, 3)) throw new ApiError("conflict", "いまは救済を使えません");
    const usedToday = r.stroke_day === today ? r.day_strokes : 0;
    const add = Math.min(n, RESCUE_DAILY_MAX - usedToday, RESCUE_TARGET - r.strokes);
    const strokes = r.strokes + add;
    const done = strokes >= RESCUE_TARGET;
    await tx.query(`update public.gacha_rescue set strokes=$2, day_strokes=$3, stroke_day=$4, done=$5 where user_id=$1`, [userId, strokes, usedToday + add, today, done]);
    if (!done) return { strokes, target: RESCUE_TARGET, restored: false };
    const cur = (await tx.query<{ streak: number; best: number }>(`select streak, best from public.gacha_login where user_id=$1 for update`, [userId]))[0];
    const streak = r.prev_streak + (cur?.streak ?? 0);
    await tx.query(`update public.gacha_login set streak=$2, best=greatest(best,$2) where user_id=$1`, [userId, streak]);
    return { strokes, target: RESCUE_TARGET, restored: true, streak };
  });
}

/** アバターをなでた回数を、今日の分に足す（「なでる」クエスト用。本人の分だけ） */
export async function addStrokes(userId: string, n: number, now = new Date()): Promise<{ today: number; target: number }> {
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new ApiError("bad_request", "回数が正しくありません");
  const r = await query<{ strokes: number }>(
    `insert into public.gacha_stroke_days (user_id, day, strokes) values ($1,$2,$3)
     on conflict (user_id, day) do update set strokes = least(100000, public.gacha_stroke_days.strokes + excluded.strokes) returning strokes`,
    [userId, jstToday(now), n]);
  return { today: r[0].strokes, target: STROKE_QUEST_TARGET };
}
