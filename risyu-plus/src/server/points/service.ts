import { addDays, isValidDate, jstToday } from "../../lib/date";
import { awardsFor, currentStreak, pointsForStreak, weekDays, weekStartOf } from "../../lib/points";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import type { AuthUser } from "../auth/session";

const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;

// ---------- 履歴への書き込み（ポイントが動くのは、ここだけ） ----------
export async function lockUser(tx: Tx, userId: string): Promise<void> {
  // 同じ人のポイント操作を1つずつ順番に処理して、二重付与・二重消費を防ぐ
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('points:' || $1::text, 0))`, [userId]);
}
export async function balanceOf(tx: Tx, userId: string): Promise<number> {
  const r = await tx.query<{ b: number }>(`select coalesce(sum(amount), 0)::int as b from public.points_ledger where user_id = $1`, [userId]);
  return r[0].b;
}
export async function addLedger(
  tx: Tx,
  e: { userId: string; kind: "earn" | "adjust" | "spend" | "refund"; amount: number; forDate: string | null; note: string; by: string; ticketId?: string },
): Promise<number> {
  const after = (await balanceOf(tx, e.userId)) + e.amount;
  await tx.query(
    `insert into public.points_ledger (user_id, kind, amount, balance_after, for_date, note, created_by, ticket_id) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [e.userId, e.kind, e.amount, after, e.forDate, e.note, e.by, e.ticketId ?? null],
  );
  return after;
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/**
 * クリアの状態から、獲得ポイントを正しい値に合わせる（クリア・取り消し・管理者の修正のすべてがここを通る）。
 * 「あるべきポイント」と「すでに付いているポイント」の差だけを履歴に足すので、何度呼んでも二重には付かない。
 * 呼ぶ側が、同じ人の lockUser を取った状態で使う。
 */
export async function recalcPoints(tx: Tx, userId: string, by: string): Promise<void> {
  const cleared = await tx.query<{ day: string }>(
    `select ${D("day")} as day from public.points_daily_clears where user_id = $1 and cleared`, [userId],
  );
  const expected = awardsFor(cleared.map((r) => r.day));
  const credited = await tx.query<{ day: string; sum: number; n: number }>(
    `select ${D("for_date")} as day, sum(amount)::int as sum, count(*) filter (where kind = 'earn')::int as n
       from public.points_ledger where user_id = $1 and for_date is not null group by for_date`, [userId],
  );
  const have = new Map(credited.map((c) => [c.day, c]));
  const days = [...new Set([...expected.keys(), ...have.keys()])].sort();
  for (const d of days) {
    const want = expected.get(d)?.points ?? 0;
    const cur = have.get(d)?.sum ?? 0;
    const diff = want - cur;
    if (diff === 0) continue;
    const firstEarn = (have.get(d)?.n ?? 0) === 0;
    const streak = expected.get(d)?.streak ?? 0;
    const note = firstEarn
      ? `${md(d)}のクリア（${streak}日連続）`
      : want === 0 ? `${md(d)}のクリア取り消し` : `${md(d)}のクリア修正（${streak}日連続）`;
    await addLedger(tx, { userId, kind: firstEarn ? "earn" : "adjust", amount: diff, forDate: d, note, by });
  }
}

// ---------- 週間目標 ----------
export type Goal = { dailyLimit: number | null; weeklyLimit: number | null };

export async function setGoal(user: AuthUser, g: Goal, now = new Date()): Promise<void> {
  if (g.dailyLimit === null && g.weeklyLimit === null) throw new ApiError("bad_request", "1日か1週間の上限を、どちらか入力してください");
  const week = weekStartOf(jstToday(now));
  try {
    await query(
      `insert into public.points_weekly_goals (user_id, week_start, daily_limit, weekly_limit) values ($1,$2,$3,$4)`,
      [user.id, week, g.dailyLimit, g.weeklyLimit],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new ApiError("conflict", "今週の目標はもう決まっています。週の途中では変更できません。来週になったら、新しく決められます");
    throw err;
  }
}

async function goalOf(userId: string, week: string): Promise<Goal | null> {
  const r = await query<{ daily_limit: number | null; weekly_limit: number | null }>(
    `select daily_limit, weekly_limit from public.points_weekly_goals where user_id = $1 and week_start = $2`, [userId, week],
  );
  return r[0] ? { dailyLimit: r[0].daily_limit, weeklyLimit: r[0].weekly_limit } : null;
}

// ---------- クリア ----------
async function applyClear(userId: string, day: string, cleared: boolean, by: string): Promise<void> {
  await withTx(async (tx) => {
    await lockUser(tx, userId);
    await tx.query(
      `insert into public.points_daily_clears (user_id, day, cleared, updated_by) values ($1,$2,$3,$4)
       on conflict (user_id, day) do update set cleared = excluded.cleared, updated_by = excluded.updated_by, updated_at = now()`,
      [userId, day, cleared, by],
    );
    await recalcPoints(tx, userId, by);
  });
}

/** 自分の「今日」のクリア／取り消し。過去の日は、管理者だけが直せる */
export async function setTodayClear(user: AuthUser, cleared: boolean, now = new Date()): Promise<void> {
  const today = jstToday(now);
  if (cleared && !(await goalOf(user.id, weekStartOf(today)))) {
    throw new ApiError("conflict", "先に、今週の目標を決めてください");
  }
  await applyClear(user.id, today, cleared, user.id);
}

/** 管理者による、過去（今日まで）のクリア判定の修正。ポイントは自動で計算し直される */
export async function adminSetClear(admin: AuthUser, targetId: string, day: string, cleared: boolean, now = new Date()): Promise<void> {
  if (admin.role !== "member") throw new ApiError("forbidden", "この操作はポイカツの管理者だけができます");
  if (!isValidDate(day) || day < "2000-01-01") throw new ApiError("bad_request", "日付が正しくありません");
  if (day > jstToday(now)) throw new ApiError("bad_request", "未来の日付は修正できません");
  const u = await query(`select 1 from public.users where id = $1`, [targetId]);
  if (u.length === 0) throw new ApiError("not_found", "ユーザーが見つかりません");
  await applyClear(targetId, day, cleared, admin.id);
}

// ---------- 画面用のまとめ ----------
export type DayState = "cleared" | "missed" | "today" | "future";
export type PointsHome = {
  today: string; weekStart: string; goal: Goal | null; todayCleared: boolean; streak: number; points: number;
  nextAward: number; week: { date: string; state: DayState; cleared: boolean }[];
  partner: { id: string; nickname: string; streak: number; todayCleared: boolean; hasGoal: boolean; goal: Goal | null; points: number } | null;
  isAdmin: boolean;
};

async function summary(userId: string, today: string) {
  const [days, bal] = await Promise.all([
    query<{ day: string; cleared: boolean }>(`select ${D("day")} as day, cleared from public.points_daily_clears where user_id = $1`, [userId]),
    query<{ b: number }>(`select coalesce(sum(amount), 0)::int as b from public.points_ledger where user_id = $1`, [userId]),
  ]);
  const clearedDays = days.filter((d) => d.cleared).map((d) => d.day);
  return { clearedDays, set: new Set(clearedDays), streak: currentStreak(clearedDays, today), points: bal[0].b };
}

export async function getHome(user: AuthUser, now = new Date()): Promise<PointsHome> {
  const today = jstToday(now);
  const weekStart = weekStartOf(today);
  const [mine, goal, others] = await Promise.all([
    summary(user.id, today), goalOf(user.id, weekStart),
    query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 order by created_at limit 1`, [user.id]),
  ]);
  const week = weekDays(weekStart).map((date) => {
    const cleared = mine.set.has(date);
    const state: DayState = cleared ? "cleared" : date > today ? "future" : date === today ? "today" : "missed";
    return { date, state, cleared };
  });
  let partner: PointsHome["partner"] = null;
  if (others[0]) {
    const [s, g] = await Promise.all([summary(others[0].id, today), goalOf(others[0].id, weekStart)]);
    partner = { id: others[0].id, nickname: others[0].nickname, streak: s.streak, todayCleared: s.set.has(today), hasGoal: g !== null, goal: g, points: s.points };
  }
  const todayCleared = mine.set.has(today);
  return {
    today, weekStart, goal, todayCleared, streak: mine.streak, points: mine.points,
    nextAward: todayCleared ? 0 : pointsForStreak(currentStreak(mine.clearedDays, addDays(today, -1)) + 1),
    week, partner, isAdmin: user.role === "member", // ポイカツの管理者は「メンバー」の側（しゅと）
  };
}

export type LedgerItem = { id: string; kind: "earn" | "adjust" | "spend" | "refund"; amount: number; balanceAfter: number; forDate: string | null; note: string; createdAt: string };
export async function getLedger(user: AuthUser, limit = 100): Promise<{ points: number; items: LedgerItem[] }> {
  const rows = await query<{ id: string; kind: LedgerItem["kind"]; amount: number; balance_after: number; for_date: string | null; note: string; created_at: Date }>(
    `select id, kind, amount, balance_after, ${D("for_date")} as for_date, note, created_at from public.points_ledger
      where user_id = $1 order by seq desc limit $2`, [user.id, Math.min(Math.max(limit, 1), 300)],
  );
  const bal = await query<{ b: number }>(`select coalesce(sum(amount), 0)::int as b from public.points_ledger where user_id = $1`, [user.id]);
  return {
    points: bal[0].b,
    items: rows.map((r) => ({ id: r.id, kind: r.kind, amount: r.amount, balanceAfter: r.balance_after, forDate: r.for_date, note: r.note, createdAt: r.created_at.toISOString() })),
  };
}
