import { randomInt } from "node:crypto";
import { addDays, jstToday } from "../../lib/date";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { grant, lockWallet } from "./service";
import {
  DEFAULT_BARISTA_CFG, GRADES, MAX_RANK, RANK_NAMES, findItem, gradeOf, rankOf, validateDrink, unlockedAt,
  type BaristaCfg, type Drink, type Grade, type Ops,
} from "../../lib/gacha/barista";
import type { BaristaResult, BaristaState, CustomerDexEntry, CustomerNotes, DayResult, Hint, PublicPlay } from "../../lib/gacha/barista-types";
import { MOODS, answerOf, evaluate, findMood, hintOf, introOf, questionsFor, type Customer } from "./barista-content";
import { PERSONAS } from "../../lib/gacha/barista-persona";
import { activeCustomers, customerById, getCatalog } from "./barista-data";

// バリスタEveryday：1プレイ＝お客さん1人。1日 maxPlays 回まで。
// ・お客さんの好み（ひみつ）はサーバーだけが持つ。質問への答えも、サーバーが返す
// ・味・満足度・経験値・給料は、すべてサーバーで計算する。チケットは1プレイにつき1回だけ（二重付与しない）
// ・その日の最高の満足度が高いほうが勝ち。翌日以降、勝った人に winBonus 枚（同点なら、ふたりとも）

const CFG_KEY = "barista_cfg";
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
function normalize(raw: Partial<BaristaCfg> | null | undefined): BaristaCfg {
  const D = DEFAULT_BARISTA_CFG;
  const arr = (a: unknown, d: number[], lo: number, hi: number) => (Array.isArray(a) && a.length === MAX_RANK && a.every((x) => isInt(x, lo, hi)) ? (a as number[]) : d);
  const expAt = arr(raw?.expAt, D.expAt, 0, 1_000_000);
  const okExp = expAt[0] === 0 && expAt.every((x, i) => i === 0 || x > expAt[i - 1]);
  const bonus = { ...D.bonus };
  for (const g of GRADES) if (isInt(raw?.bonus?.[g], 0, 1000)) bonus[g] = raw!.bonus![g]!;
  return { maxPlays: isInt(raw?.maxPlays, 1, 50) ? raw!.maxPlays! : D.maxPlays, winBonus: isInt(raw?.winBonus, 0, 1000) ? raw!.winBonus! : D.winBonus, expAt: okExp ? expAt : D.expAt, baseSalary: arr(raw?.baseSalary, D.baseSalary, 0, 1000), bonus };
}
export async function getConfig(q: Pick<Tx, "query"> = { query }): Promise<BaristaCfg> {
  const r = await q.query<{ value: string }>(`select value from public.points_meta where key = $1`, [CFG_KEY]);
  let raw: Partial<BaristaCfg> = {};
  try { raw = r[0] ? JSON.parse(r[0].value) : {}; } catch { raw = {}; }
  return normalize(raw);
}
export async function putConfig(c: BaristaCfg): Promise<BaristaCfg> {
  const bad = (m: string) => new ApiError("bad_request", m);
  if (!isInt(c.maxPlays, 1, 50)) throw bad("1日の回数は1〜50で入力してください");
  if (!isInt(c.winBonus, 0, 1000)) throw bad("勝ちボーナスは0〜1000で入力してください");
  if (!Array.isArray(c.expAt) || c.expAt.length !== MAX_RANK || !c.expAt.every((x) => isInt(x, 0, 1_000_000))) throw bad("必要経験値は、10個の整数で入力してください");
  if (c.expAt[0] !== 0) throw bad("ランク1の必要経験値は0にしてください");
  for (let i = 1; i < MAX_RANK; i++) if (c.expAt[i] <= c.expAt[i - 1]) throw bad("必要経験値は、ランクが上がるほど大きくしてください");
  if (!Array.isArray(c.baseSalary) || c.baseSalary.length !== MAX_RANK || !c.baseSalary.every((x) => isInt(x, 0, 1000))) throw bad("基本給は、10個の整数（0〜1000）で入力してください");
  for (const g of GRADES) if (!isInt(c.bonus?.[g], 0, 1000)) throw bad(`満足度ボーナス（${g}）は0〜1000で入力してください`);
  await query(`insert into public.points_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [CFG_KEY, JSON.stringify(c)]);
  return getConfig();
}

const totalExp = async (q: Pick<Tx, "query">, userId: string) => (await q.query<{ e: number }>(`select coalesce(sum(exp),0)::int as e from public.barista_plays where user_id=$1 and finished_at is not null and not is_test`, [userId]))[0].e;

export type { BaristaResult, BaristaState, CustomerNotes, DayResult, PublicPlay };
type PlayRow = { id: string; customer: string; mood: string; rank_at_start: number; asked: string[] };
async function publicOf(p: PlayRow, q: Pick<Tx, "query"> = { query }): Promise<PublicPlay> {
  const c = (await customerById(p.customer, q))!, m = findMood(p.mood)!;
  const qs = questionsFor(c);
  return {
    playId: p.id, customer: { id: c.id, name: c.name, emoji: c.emoji, sprite: c.sprite }, intro: introOf(c, m, p.id), rank: p.rank_at_start,
    questions: qs.map((x) => ({ id: x.id, text: x.text })),
    asked: p.asked.map((id) => ({ id, q: qs.find((x) => x.id === id)!.text, a: answerOf(c, m, id, p.id)!, hint: hintOf(c, m, id) })),
  };
}
const personaLabel = (c: Customer) => PERSONAS.find((x) => x.id === c.persona)?.label ?? "";

/** お客さんの「いままでに分かった好み」：これまでに聞いた答えを、日ごとにまとめる */
export async function customerNotes(userId: string, customerId: string): Promise<CustomerNotes> {
  const c = await customerById(customerId);
  if (!c) throw new ApiError("not_found", "お客さんが見つかりません");
  const rows = await query<{ id: string; day: string; mood: string; asked: string[]; grade: string | null; satisfaction: number | null; finished: boolean }>(
    `select id, to_char(day,'YYYY-MM-DD') as day, mood, asked, grade, satisfaction, (finished_at is not null) as finished from public.barista_plays where user_id=$1 and customer=$2 and not is_test order by started_at desc limit 30`, [userId, customerId]);
  const qs = questionsFor(c);
  const habits: CustomerNotes["habits"] = []; const days: CustomerNotes["days"] = [];
  for (const r of rows) {
    const m = findMood(r.mood); if (!m) continue;
    const lines: { q: string; a: string }[] = [];
    for (const id of r.asked) {
      const q = qs.find((x) => x.id === id); if (!q) continue;
      const a = answerOf(c, m, id, r.id)!;
      if (id === "personal") { if (!habits.some((h) => h.q === q.text)) habits.push({ q: q.text, a }); } else lines.push({ q: q.text, a });
    }
    if (lines.length) days.push({ day: r.day, mood: m.label, grade: (r.grade as Grade | null), lines });
  }
  const done = rows.filter((r) => r.finished);
  const best = done.reduce<number | null>((b, r) => (r.satisfaction !== null && (b === null || r.satisfaction > b) ? r.satisfaction : b), null);
  return { customer: { id: c.id, name: c.name, emoji: c.emoji, sprite: c.sprite, persona: personaLabel(c), tail: c.tail }, visits: done.length, bestSatisfaction: best, bestGrade: best === null ? null : gradeOf(best), habits, days };
}

const outcomeOf = (me: number | null, pa: number | null): DayResult["outcome"] => me === null || pa === null ? "none" : me > pa ? "win" : me < pa ? "lose" : "tie";
async function dayBests(q: Pick<Tx, "query">, from: string) {
  const r = await q.query<{ day: string; user_id: string; b: number }>(`select to_char(day,'YYYY-MM-DD') as day, user_id, max(satisfaction)::int as b from public.barista_plays where finished_at is not null and not is_test and day >= $1 group by day, user_id`, [from]);
  return new Map(r.map((x) => [`${x.day}|${x.user_id}`, x.b]));
}

/** 画面用のまとめ。ついでに、終わった日の勝ちボーナスを（自分の分だけ）受け取らせる */
export async function getState(userId: string, now = new Date()): Promise<BaristaState> {
  const today = jstToday(now), from = addDays(today, -60);
  const other = (await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]))[0] ?? null;
  const cfg = await getConfig();
  let settled = 0;
  const balance = await withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    if (other) {
      const b = await dayBests(tx, from);
      for (let d = addDays(today, -1); d >= addDays(today, -14); d = addDays(d, -1)) {
        const o = outcomeOf(b.get(`${d}|${userId}`) ?? null, b.get(`${d}|${other.id}`) ?? null);
        if (cfg.winBonus > 0 && (o === "win" || o === "tie") && (await grant(tx, userId, w, cfg.winBonus, "minigame_win", `bawin:${d}:${userId}`))) settled += cfg.winBonus;
      }
    }
    return w.tickets;
  });
  const b = await dayBests({ query }, from);
  const exp = await totalExp({ query }, userId);
  const rank = rankOf(exp, cfg.expAt);
  const used = (await query<{ n: number }>(`select count(*)::int as n from public.barista_plays where user_id=$1 and day=$2 and not is_test`, [userId, today]))[0].n;
  const hi = async (uid: string | undefined) => (uid ? (await query<{ b: number | null }>(`select max(satisfaction)::int as b from public.barista_plays where user_id=$1 and finished_at is not null and not is_test`, [uid]))[0].b : null);
  const open = (await query<PlayRow>(`select id, customer, mood, rank_at_start, asked from public.barista_plays where user_id=$1 and day=$2 and finished_at is null and not is_test order by started_at desc limit 1`, [userId, today]))[0];
  const testOpen = (await query<PlayRow>(`select id, customer, mood, rank_at_start, asked from public.barista_plays where user_id=$1 and finished_at is null and is_test order by started_at desc limit 1`, [userId]))[0];
  const visits = (await query<{ n: number }>(`select count(*)::int as n from public.barista_plays where user_id=$1 and finished_at is not null and not is_test`, [userId]))[0].n;
  const gradeCounts = { S: 0, A: 0, B: 0, C: 0, D: 0 } as Record<Grade, number>;
  for (const r of await query<{ grade: Grade; n: number }>(`select grade, count(*)::int as n from public.barista_plays where user_id=$1 and finished_at is not null and not is_test and grade is not null group by grade`, [userId])) gradeCounts[r.grade] = r.n;
  const results: DayResult[] = []; const wins = { me: 0, partner: 0 };
  if (other) for (let d = addDays(today, -1); d >= from; d = addDays(d, -1)) {
    const me = b.get(`${d}|${userId}`) ?? null, pa = b.get(`${d}|${other.id}`) ?? null, o = outcomeOf(me, pa);
    if (o === "win") wins.me++; else if (o === "lose") wins.partner++;
    if (results.length < 7 && (me !== null || pa !== null)) results.push({ day: d, me, partner: pa, outcome: o });
  }
  return {
    today, tickets: balance, maxPlays: cfg.maxPlays, used, left: Math.max(0, cfg.maxPlays - used),
    rank, rankName: RANK_NAMES[rank - 1], exp, rankFrom: cfg.expAt[rank - 1], rankTo: rank >= MAX_RANK ? null : cfg.expAt[rank],
    best: b.get(`${today}|${userId}`) ?? null, high: await hi(userId), partnerHigh: await hi(other?.id), visits,
    partner: other ? { nickname: other.nickname, best: b.get(`${today}|${other.id}`) ?? null, played: (await query<{ n: number }>(`select count(*)::int as n from public.barista_plays where user_id=$1 and day=$2 and finished_at is not null and not is_test`, [other.id, today]))[0].n } : null,
    results, wins, settled, winBonus: cfg.winBonus,
    play: open ? await publicOf(open) : null, testPlay: testOpen ? await publicOf(testOpen) : null, salary: { base: cfg.baseSalary[rank - 1], bonus: cfg.bonus }, catalog: await getCatalog(), gradeCounts,
  };
}

/** お客さんを迎える。途中のプレイがあれば、それを続ける（回数は増えない） */
export async function startPlay(userId: string, now = new Date(), test = false): Promise<PublicPlay> {
  const day = jstToday(now);
  return withTx(async (tx) => {
    await lockWallet(tx, userId);
    if (test) {
      // テストプレイ：回数にも経験値にも数えない。途中のテストがあれば、それを続ける（日をまたいでもOK）
      const t = (await tx.query<PlayRow>(`select id, customer, mood, rank_at_start, asked from public.barista_plays where user_id=$1 and finished_at is null and is_test order by started_at desc limit 1`, [userId]))[0];
      if (t) return publicOf(t, tx);
      const rank = MAX_RANK;   // テストは動作確認用：すべての材料を使える
      const pool = await activeCustomers(tx);
      const c = pool[randomInt(pool.length)], m = MOODS[randomInt(MOODS.length)];
      const row = (await tx.query<PlayRow>(`insert into public.barista_plays (user_id, day, started_at, customer, mood, rank_at_start, is_test) values ($1,$2,$3,$4,$5,$6,true) returning id, customer, mood, rank_at_start, asked`, [userId, day, now, c.id, m.id, rank]))[0];
      return publicOf(row, tx);
    }
    const open = (await tx.query<PlayRow>(`select id, customer, mood, rank_at_start, asked from public.barista_plays where user_id=$1 and day=$2 and finished_at is null and not is_test order by started_at desc limit 1`, [userId, day]))[0];
    if (open) return publicOf(open, tx);
    const cfg = await getConfig(tx);
    const used = (await tx.query<{ n: number }>(`select count(*)::int as n from public.barista_plays where user_id=$1 and day=$2 and not is_test`, [userId, day]))[0].n;
    if (used >= cfg.maxPlays) throw new ApiError("conflict", `バリスタEverydayは、今日は${cfg.maxPlays}回までです。また明日！`);
    const rank = rankOf(await totalExp(tx, userId), cfg.expAt);
    const pool = await activeCustomers(tx);
    const c = pool[randomInt(pool.length)], m = MOODS[randomInt(MOODS.length)];
    const row = (await tx.query<PlayRow>(`insert into public.barista_plays (user_id, day, started_at, customer, mood, rank_at_start) values ($1,$2,$3,$4,$5,$6) returning id, customer, mood, rank_at_start, asked`, [userId, day, now, c.id, m.id, rank]))[0];
    return publicOf(row, tx);
  });
}

export async function ask(userId: string, playId: string, qid: string): Promise<{ id: string; q: string; a: string; hint: Hint | null; left: number }> {
  return withTx(async (tx) => {
    await lockWallet(tx, userId);
    const p = (await tx.query<PlayRow & { finished_at: Date | null }>(`select id, customer, mood, rank_at_start, asked, finished_at from public.barista_plays where id=$1 and user_id=$2 for update`, [playId, userId]))[0];
    if (!p) throw new ApiError("not_found", "接客が見つかりません");
    if (p.finished_at) throw new ApiError("conflict", "この接客は、もう終わっています");
    const c = (await customerById(p.customer, tx))!, m = findMood(p.mood)!;
    const q = questionsFor(c).find((x) => x.id === qid);
    if (!q) throw new ApiError("bad_request", "質問が正しくありません");
    if (p.asked.includes(qid)) return { id: qid, q: q.text, a: answerOf(c, m, qid, p.id)!, hint: hintOf(c, m, qid), left: 3 - p.asked.length };   // もう聞いた質問は、回数をへらさない
    if (p.asked.length >= 3) throw new ApiError("conflict", "質問は、1人のお客さんにつき3回までです");
    await tx.query(`update public.barista_plays set asked = array_append(asked, $2) where id=$1`, [playId, qid]);
    return { id: qid, q: q.text, a: answerOf(c, m, qid, p.id)!, hint: hintOf(c, m, qid), left: 3 - p.asked.length - 1 };
  });
}

export async function finishPlay(userId: string, playId: string, drink: Drink, ops: Ops, now = new Date()): Promise<BaristaResult> {
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const p = (await tx.query<PlayRow & { day: string; finished_at: Date | null; is_test: boolean }>(`select id, customer, mood, rank_at_start, asked, finished_at, is_test, to_char(day,'YYYY-MM-DD') as day from public.barista_plays where id=$1 and user_id=$2 for update`, [playId, userId]))[0];
    if (!p) throw new ApiError("not_found", "接客が見つかりません");
    if (p.finished_at) throw new ApiError("conflict", "この接客は、もう終わっています");
    const catalog = await getCatalog(tx);
    const err = validateDrink(drink, p.rank_at_start, catalog);
    if (err) throw new ApiError("bad_request", err);
    const cfg = await getConfig(tx);
    const c = (await customerById(p.customer, tx))!, m = findMood(p.mood)!;
    const ev = evaluate(c, m, drink, ops, catalog, p.id);
    const expBefore = await totalExp(tx, userId);
    if (p.is_test) {
      // テスト：結果だけ見せる。経験値・チケット・記録は、いっさい変えない
      await tx.query(`update public.barista_plays set finished_at=$2, drink=$3, ops=$4, satisfaction=$5, grade=$6, exp=0, tickets=0 where id=$1`, [playId, now, JSON.stringify(drink), JSON.stringify(ops), ev.satisfaction, ev.grade]);
      const rk = rankOf(expBefore, cfg.expAt);
      const nm = `${drink.base === "cold" ? "アイス" : "ホット"}${drink.milk === "none" ? "ブラック" : "ラテ"}（${findItem("bean", drink.bean, catalog)!.name}・${findItem("ext", drink.ext, catalog)!.name}）`;
      const { taste, target, scores, satisfaction, grade, good, improve, comment, bye } = ev;
      return {
        test: true, customer: { name: c.name, emoji: c.emoji, sprite: c.sprite }, drinkName: nm, eval: { taste, target, scores, satisfaction, grade, exp: 0, good, improve, comment, bye },
        tickets: { base: 0, bonus: 0, total: 0 }, exp: { gained: 0, total: expBefore, rank: rk, rankName: RANK_NAMES[rk - 1], from: cfg.expAt[rk - 1], to: rk >= MAX_RANK ? null : cfg.expAt[rk], prevRank: rk },
        unlocked: [], best: satisfaction, prevHigh: satisfaction, newHigh: false, balance: w.tickets, visits: 0,
      };
    }
    const prevRank = rankOf(expBefore, cfg.expAt), rankNow = rankOf(expBefore + ev.exp, cfg.expAt);
    const base = cfg.baseSalary[prevRank - 1], bonus = cfg.bonus[ev.grade], total = base + bonus;
    const prevHigh = (await tx.query<{ b: number | null }>(`select max(satisfaction)::int as b from public.barista_plays where user_id=$1 and finished_at is not null and not is_test`, [userId]))[0].b ?? 0;
    await tx.query(`update public.barista_plays set finished_at=$2, drink=$3, ops=$4, satisfaction=$5, grade=$6, exp=$7, tickets=$8 where id=$1`, [playId, now, JSON.stringify(drink), JSON.stringify(ops), ev.satisfaction, ev.grade, ev.exp, total]);
    await grant(tx, userId, w, total, "minigame", `ba:${playId}`);
    const best = (await tx.query<{ b: number }>(`select max(satisfaction)::int as b from public.barista_plays where user_id=$1 and day=$2 and not is_test`, [userId, p.day]))[0].b;
    const visits = (await tx.query<{ n: number }>(`select count(*)::int as n from public.barista_plays where user_id=$1 and customer=$2 and finished_at is not null and not is_test`, [userId, p.customer]))[0].n;
    const unlocked: BaristaResult["unlocked"] = [];
    for (let r = prevRank + 1; r <= rankNow; r++) for (const u of unlockedAt(r, catalog)) unlocked.push({ cat: u.cat, id: u.item.id, name: u.item.name, emoji: u.item.emoji });
    const drinkName = `${drink.base === "cold" ? "アイス" : "ホット"}${drink.milk === "none" ? "ブラック" : "ラテ"}（${findItem("bean", drink.bean, catalog)!.name}・${findItem("ext", drink.ext, catalog)!.name}）`;
    const { taste, target, scores, satisfaction, grade, exp, good, improve, comment, bye } = ev;
    return {
      customer: { name: c.name, emoji: c.emoji, sprite: c.sprite }, drinkName, eval: { taste, target, scores, satisfaction, grade, exp, good, improve, comment, bye },
      tickets: { base, bonus, total }, exp: { gained: ev.exp, total: expBefore + ev.exp, rank: rankNow, rankName: RANK_NAMES[rankNow - 1], from: cfg.expAt[rankNow - 1], to: rankNow >= MAX_RANK ? null : cfg.expAt[rankNow], prevRank },
      unlocked, best, prevHigh, newHigh: ev.satisfaction > prevHigh, balance: w.tickets, visits,
    };
  });
}

/** お客様図鑑：来店したことのあるお客さんだけ、名前と好みが見られる（まだのお客さんは、シルエット） */
export async function customerDex(userId: string): Promise<CustomerDexEntry[]> {
  const pool = await activeCustomers();
  const rows = await query<{ customer: string; n: number; b: number | null }>(
    `select customer, count(*)::int as n, max(satisfaction)::int as b from public.barista_plays where user_id=$1 and finished_at is not null and not is_test group by customer`, [userId]);
  const by = new Map(rows.map((r) => [r.customer, r]));
  return pool.map((c) => {
    const r = by.get(c.id), met = !!r;
    return { id: c.id, sprite: c.sprite, met, name: met ? c.name : "？？？", emoji: met ? c.emoji : "❔", persona: met ? personaLabel(c) : "", visits: r?.n ?? 0, best: r?.b ?? null, bestGrade: r?.b == null ? null : gradeOf(r.b) };
  });
}
