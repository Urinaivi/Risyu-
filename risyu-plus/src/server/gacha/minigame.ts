import { addDays, jstToday } from "../../lib/date";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { grant, lockWallet } from "./service";
import { CELLS, MAX_PLAYS, MAX_PLAY_TICKETS, ROUNDS, SHOW_MS, STEP_MS, WIN_BONUS, scoreOf, targetsFor, ticketsForScore, type Hit } from "../../lib/gacha/minigame";
export { CELLS, ROUNDS };

// ミニゲーム「ほしキャッチ」：光ったマスを、すばやくタッチする。ふたりは、その日、同じ並びで遊ぶ。
// ・1日に MAX_PLAYS 回まで。1回ごとに、点数に応じてチケット（最大 MAX_PLAY_TICKETS 枚）
// ・その日の自己ベストが高いほうが勝ち。翌日以降、勝った人に WIN_BONUS 枚（同点なら、ふたりとも）
// ・点数はサーバーで、送られてきたタッチの記録から計算し直す（画面の点数は信用しない）
export async function startPlay(userId: string, now = new Date()): Promise<{ playId: string; day: string; targets: number[]; rounds: number; stepMs: number; showMs: number; cells: number; left: number }> {
  const day = jstToday(now);
  return withTx(async (tx) => {
    await lockWallet(tx, userId);   // 同じ人の操作を、1つずつ順番に
    const n = (await tx.query<{ n: number }>(`select count(*)::int as n from public.gacha_minigame_plays where user_id=$1 and day=$2`, [userId, day]))[0].n;
    if (n >= MAX_PLAYS) throw new ApiError("conflict", `今日は${MAX_PLAYS}回まで遊べます。また明日！`);
    const id = (await tx.query<{ id: string }>(`insert into public.gacha_minigame_plays (user_id, day, started_at) values ($1,$2,$3) returning id`, [userId, day, now]))[0].id;
    return { playId: id, day, targets: targetsFor(day), rounds: ROUNDS, stepMs: STEP_MS, showMs: SHOW_MS, cells: CELLS, left: MAX_PLAYS - n - 1 };
  });
}

export async function finishPlay(userId: string, playId: string, hits: Hit[], now = new Date()): Promise<{ score: number; tickets: number; best: number; balance: number }> {
  return withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    const p = (await tx.query<{ day: string; started_at: Date; finished_at: Date | null }>(
      `select to_char(day,'YYYY-MM-DD') as day, started_at, finished_at from public.gacha_minigame_plays where id=$1 and user_id=$2 for update`, [playId, userId]))[0];
    if (!p) throw new ApiError("not_found", "このゲームが見つかりません");
    if (p.finished_at) throw new ApiError("conflict", "このゲームは、もう終わっています");
    const elapsed = now.getTime() - p.started_at.getTime();
    if (elapsed < ROUNDS * STEP_MS - 2500) throw new ApiError("bad_request", "ゲームの記録が正しくありません");
    if (elapsed > 10 * 60_000) throw new ApiError("conflict", "時間がたちすぎて、記録できませんでした");
    const score = scoreOf(p.day, hits);
    const tickets = ticketsForScore(score);
    await tx.query(`update public.gacha_minigame_plays set finished_at=$2, score=$3, tickets=$4 where id=$1`, [playId, now, score, tickets]);
    await grant(tx, userId, w, tickets, "minigame", `mg:${playId}`);
    const best = (await tx.query<{ b: number }>(`select max(score)::int as b from public.gacha_minigame_plays where user_id=$1 and day=$2`, [userId, p.day]))[0].b ?? score;
    return { score, tickets, best, balance: w.tickets };
  });
}

type Best = Map<string, number>;   // "day|userId" → 自己ベスト
async function bests(q: Pick<Tx, "query">, from: string): Promise<Best> {
  const r = await q.query<{ day: string; user_id: string; b: number }>(
    `select to_char(day,'YYYY-MM-DD') as day, user_id, max(score)::int as b from public.gacha_minigame_plays where finished_at is not null and day >= $1 group by day, user_id`, [from]);
  return new Map(r.map((x) => [`${x.day}|${x.user_id}`, x.b]));
}
export type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
const outcomeOf = (me: number | null, pa: number | null): DayResult["outcome"] => me === null || pa === null ? "none" : me > pa ? "win" : me < pa ? "lose" : "tie";

export type MiniState = {
  today: string; tickets: number; used: number; left: number; max: number; best: number | null; winBonus: number; maxPlayTickets: number;
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number;
};

/** 画面用のまとめ。ついでに、終わった日の勝ちボーナスを（自分の分だけ）受け取らせる */
export async function getState(userId: string, now = new Date()): Promise<MiniState> {
  const today = jstToday(now);
  const from = addDays(today, -60);
  const other = (await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [userId]))[0] ?? null;
  let settled = 0;
  const balance = await withTx(async (tx) => {
    const w = await lockWallet(tx, userId);
    if (other) {
      const b = await bests(tx, from);
      for (let d = addDays(today, -1); d >= addDays(today, -14); d = addDays(d, -1)) {
        const o = outcomeOf(b.get(`${d}|${userId}`) ?? null, b.get(`${d}|${other.id}`) ?? null);
        if ((o === "win" || o === "tie") && (await grant(tx, userId, w, WIN_BONUS, "minigame_win", `mgwin:${d}:${userId}`))) settled += WIN_BONUS;
      }
    }
    return w.tickets;
  });
  const b = await bests({ query }, from);
  const used = (await query<{ n: number }>(`select count(*)::int as n from public.gacha_minigame_plays where user_id=$1 and day=$2`, [userId, today]))[0].n;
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
    today, tickets: balance, used, left: Math.max(0, MAX_PLAYS - used), max: MAX_PLAYS, best: b.get(`${today}|${userId}`) ?? null, winBonus: WIN_BONUS, maxPlayTickets: MAX_PLAY_TICKETS,
    partner: other ? { nickname: other.nickname, best: b.get(`${today}|${other.id}`) ?? null, played: pPlayed } : null,
    results, wins, settled,
  };
}
