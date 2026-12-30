import { addDays, jstToday } from "../../lib/date";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { grant, lockWallet } from "./service";
import {
  CATCH, DEFAULT_CONFIG, GAMES, GAME_KEYS, MEMORY, catchPlan, memorySeq, minElapsedMs, scoreOf, ticketsForScore, timingPlan,
  type GameKey, type MgConfig, type Payload,
} from "../../lib/gacha/minigame";

// ミニゲーム（3種類）：ふたりは、その日、同じ並びで遊ぶ。
// ・1日に、ゲームごとに maxPlays 回まで。1回ごとに、点数に応じてチケット（枚数のきまりは管理者が決める）
// ・その日の「ゲームごとの自己ベスト」の合計が高いほうが勝ち。翌日以降、勝った人に winBonus 枚（同点なら、ふたりとも）
// ・点数はサーバーで、送られてきた記録から計算し直す（画面の点数は信用しない）

const CFG_KEY = "minigame_cfg";
const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : d);
export async function getConfig(q: Pick<Tx, "query"> = { query }): Promise<MgConfig> {
  const r = await q.query<{ value: string }>(`select value from public.points_meta where key = $1`, [CFG_KEY]);
  let raw: Partial<MgConfig> & { games?: Partial<Record<GameKey, Partial<{ perTicket: number; maxTickets: number }>>> } = {};
  try { raw = r[0] ? JSON.parse(r[0].value) : {}; } catch { raw = {}; }
  const games = {} as MgConfig["games"];
  for (const k of GAME_KEYS) games[k] = { perTicket: int(raw.games?.[k]?.perTicket, 1, 100000, DEFAULT_CONFIG.games[k].perTicket), maxTickets: int(raw.games?.[k]?.maxTickets, 0, 1000, DEFAULT_CONFIG.games[k].maxTickets) };
  return { maxPlays: int(raw.maxPlays, 1, 50, DEFAULT_CONFIG.maxPlays), winBonus: int(raw.winBonus, 0, 1000, DEFAULT_CONFIG.winBonus), games };
}
export async function putConfig(c: MgConfig): Promise<MgConfig> {
  const bad = (m: string) => new ApiError("bad_request", m);
  if (!Number.isInteger(c.maxPlays) || c.maxPlays < 1 || c.maxPlays > 50) throw bad("1日の回数は1〜50で入力してください");
  if (!Number.isInteger(c.winBonus) || c.winBonus < 0 || c.winBonus > 1000) throw bad("勝ちボーナスは0〜1000で入力してください");
  for (const k of GAME_KEYS) {
    const g = c.games[k];
    if (!g || !Number.isInteger(g.perTicket) || g.perTicket < 1 || g.perTicket > 100000) throw bad(`「${GAMES[k].label}」の、チケット1枚ぶんの点数は1〜100000で入力してください`);
    if (!Number.isInteger(g.maxTickets) || g.maxTickets < 0 || g.maxTickets > 1000) throw bad(`「${GAMES[k].label}」の、1回の最大枚数は0〜1000で入力してください`);
  }
  await query(`insert into public.points_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [CFG_KEY, JSON.stringify(c)]);
  return getConfig();
}

export type Started = {
  playId: string; day: string; game: GameKey; left: number;
  catch?: { rounds: number; stepMs: number; showMs: number; cells: number; targets: number[]; decoys: (number | null)[] };
  memory?: { cells: number; seq: number[]; showMs: number; gapMs: number };
  timing?: { rounds: { period: number; center: number; half: number }[] };
};
export async function startPlay(userId: string, game: GameKey, now = new Date()): Promise<Started> {
  if (!GAME_KEYS.includes(game)) throw new ApiError("bad_request", "ゲームの種類が正しくありません");
  const day = jstToday(now);
  return withTx(async (tx) => {
    await lockWallet(tx, userId);   // 同じ人の操作を、1つずつ順番に
    const cfg = await getConfig(tx);
    const n = (await tx.query<{ n: number }>(`select count(*)::int as n from public.gacha_minigame_plays where user_id=$1 and day=$2 and game=$3`, [userId, day, game]))[0].n;
    if (n >= cfg.maxPlays) throw new ApiError("conflict", `「${GAMES[game].label}」は、今日は${cfg.maxPlays}回まで遊べます。また明日！`);
    const id = (await tx.query<{ id: string }>(`insert into public.gacha_minigame_plays (user_id, day, started_at, game) values ($1,$2,$3,$4) returning id`, [userId, day, now, game]))[0].id;
    const out: Started = { playId: id, day, game, left: cfg.maxPlays - n - 1 };
    if (game === "catch") { const pl = catchPlan(day, n); out.catch = { rounds: CATCH.ROUNDS, stepMs: CATCH.STEP_MS, showMs: CATCH.SHOW_MS, cells: CATCH.CELLS, targets: pl.map((r) => r.t), decoys: pl.map((r) => r.d) }; }
    else if (game === "memory") out.memory = { cells: MEMORY.CELLS, seq: memorySeq(day, n), showMs: MEMORY.SHOW_MS, gapMs: MEMORY.GAP_MS };
    else out.timing = { rounds: timingPlan(day, n) };
    return out;
  });
}

export async function finishPlay(userId: string, playId: string, payload: Payload, now = new Date()): Promise<{ score: number; tickets: number; best: number; balance: number; game: GameKey; prevHigh: number; newHigh: boolean }> {
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const p = (await tx.query<{ day: string; started_at: Date; finished_at: Date | null; game: GameKey; n: number }>(
      `select to_char(day,'YYYY-MM-DD') as day, started_at, finished_at, game,
              (select count(*)::int from public.gacha_minigame_plays o where o.user_id = m.user_id and o.day = m.day and o.game = m.game and (o.started_at, o.id) < (m.started_at, m.id)) as n
         from public.gacha_minigame_plays m where id=$1 and user_id=$2 for update`, [playId, userId]))[0];
    if (!p) throw new ApiError("not_found", "このゲームが見つかりません");
    if (p.finished_at) throw new ApiError("conflict", "このゲームは、もう終わっています");
    const elapsed = now.getTime() - p.started_at.getTime();
    if (elapsed < minElapsedMs(p.game, payload)) throw new ApiError("bad_request", "ゲームの記録が正しくありません");
    if (elapsed > 10 * 60_000) throw new ApiError("conflict", "時間がたちすぎて、記録できませんでした");
    const cfg = await getConfig(tx);
    const score = scoreOf(p.game, p.day, p.n, payload);
    const prevHigh = (await tx.query<{ b: number | null }>(`select max(score)::int as b from public.gacha_minigame_plays where user_id=$1 and game=$2 and finished_at is not null`, [userId, p.game]))[0].b ?? 0;
    const tickets = ticketsForScore(cfg.games[p.game], score);
    await tx.query(`update public.gacha_minigame_plays set finished_at=$2, score=$3, tickets=$4 where id=$1`, [playId, now, score, tickets]);
    await grant(tx, userId, w, tickets, "minigame", `mg:${playId}`);
    const best = (await tx.query<{ b: number }>(`select max(score)::int as b from public.gacha_minigame_plays where user_id=$1 and day=$2 and game=$3`, [userId, p.day, p.game]))[0].b ?? score;
    return { score, tickets, best, balance: w.tickets, game: p.game, prevHigh, newHigh: score > prevHigh };
  });
}

type Best = Map<string, number>;   // "day|userId" → 自己ベスト
async function bests(q: Pick<Tx, "query">, from: string): Promise<Best> {
  const r = await q.query<{ day: string; user_id: string; b: number }>(
    `select day, user_id, sum(b)::int as b from (
       select to_char(day,'YYYY-MM-DD') as day, user_id, game, max(score) as b from public.gacha_minigame_plays where finished_at is not null and day >= $1 group by day, user_id, game) t
     group by day, user_id`, [from]);
  return new Map(r.map((x) => [`${x.day}|${x.user_id}`, x.b]));
}
export type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
const outcomeOf = (me: number | null, pa: number | null): DayResult["outcome"] => me === null || pa === null ? "none" : me > pa ? "win" : me < pa ? "lose" : "tie";

export type MiniState = {
  today: string; tickets: number; max: number; best: number | null; winBonus: number;
  games: { key: GameKey; label: string; icon: string; rule: string; used: number; left: number; best: number | null; high: number | null; partnerHigh: number | null; perTicket: number; maxTickets: number }[];
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number;
};

/** 画面用のまとめ。ついでに、終わった日の勝ちボーナスを（自分の分だけ）受け取らせる */
export async function getState(userId: string, now = new Date()): Promise<MiniState> {
  const today = jstToday(now);
  const from = addDays(today, -60);
  const other = (await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]))[0] ?? null;
  let settled = 0;
  const cfg = await getConfig();
  const balance = await withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    if (other) {
      const b = await bests(tx, from);
      for (let d = addDays(today, -1); d >= addDays(today, -14); d = addDays(d, -1)) {
        const o = outcomeOf(b.get(`${d}|${userId}`) ?? null, b.get(`${d}|${other.id}`) ?? null);
        if (cfg.winBonus > 0 && (o === "win" || o === "tie") && (await grant(tx, userId, w, cfg.winBonus, "minigame_win", `mgwin:${d}:${userId}`))) settled += cfg.winBonus;
      }
    }
    return w.tickets;
  });
  const b = await bests({ query }, from);
  const mine = await query<{ game: GameKey; n: number; b: number | null }>(`select game, count(*)::int as n, max(score)::int as b from public.gacha_minigame_plays where user_id=$1 and day=$2 group by game`, [userId, today]);
  const highs = await query<{ user_id: string; game: GameKey; b: number }>(`select user_id, game, max(score)::int as b from public.gacha_minigame_plays where finished_at is not null group by user_id, game`);
  const high = (uid: string | undefined, k: GameKey) => (uid ? highs.find((x) => x.user_id === uid && x.game === k)?.b ?? null : null);
  const games = GAME_KEYS.map((k) => {
    const m = mine.find((x) => x.game === k);
    return { key: k, label: GAMES[k].label, icon: GAMES[k].icon, rule: GAMES[k].rule, used: m?.n ?? 0, left: Math.max(0, cfg.maxPlays - (m?.n ?? 0)), best: m?.b ?? null, high: high(userId, k), partnerHigh: high(other?.id, k), perTicket: cfg.games[k].perTicket, maxTickets: cfg.games[k].maxTickets };
  });
  const results: DayResult[] = [];
  const wins = { me: 0, partner: 0 };
  if (other) {
    for (let d = addDays(today, -1); d >= from; d = addDays(d, -1)) {
      const me = b.get(`${d}|${userId}`) ?? null, pa = b.get(`${d}|${other.id}`) ?? null;
      const o = outcomeOf(me, pa);
      if (o === "win") wins.me++; else if (o === "lose") wins.partner++;
      if (results.length < 7 && (me !== null || pa !== null)) results.push({ day: d, me, partner: pa, outcome: o });
    }
  }
  const pPlayed = other ? (await query<{ n: number }>(`select count(*)::int as n from public.gacha_minigame_plays where user_id=$1 and day=$2 and finished_at is not null`, [other.id, today]))[0].n : 0;
  return {
    today, tickets: balance, max: cfg.maxPlays, best: b.get(`${today}|${userId}`) ?? null, winBonus: cfg.winBonus, games,
    partner: other ? { nickname: other.nickname, best: b.get(`${today}|${other.id}`) ?? null, played: pPlayed } : null,
    results, wins, settled,
  };
}
