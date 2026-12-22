import { query, withTx } from "../db";
import { ApiError } from "../errors";
import type { AuthUser } from "../auth/session";
import { averagePeriodDays, predictCycle, type CycleInfo } from "../../lib/cycle-calc";
import { addDays, diffDays, gridStart, isValidMonth, jstToday } from "../../lib/date";

const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_PERIOD_DAYS = 31;

function assertId(id: string): void {
  if (!UUID.test(id)) throw new ApiError("not_found", "見つかりませんでした");
}
function assertAdmin(user: AuthUser): void {
  if (user.role !== "admin") throw new ApiError("forbidden", "生理の記録を変更できるのは管理者だけです");
}
/** 文字数は「見た目の文字数」（コードポイント）で数える */
export function memoLength(s: string): number {
  return Array.from(s.trim()).length;
}

export type Memo = {
  id: string; date: string; body: string; createdBy: string; createdByName: string;
  mine: boolean; version: number;
};
export type Period = { id: string; start: string; end: string | null; version: number };
export type Spotting = { id: string; date: string };
export type DayDetail = { date: string; flow: "heavy" | "normal" | "light" | null; irritability: number | null; symptoms: string[] };
export const SYMPTOMS = ["headache", "cramps", "backache", "tired"] as const;

type MemoRow = { id: string; d: string; body: string; created_by: string; nick: string; version: number };
const toMemo = (r: MemoRow, me: string): Memo => ({
  id: r.id, date: r.d, body: r.body, createdBy: r.created_by, createdByName: r.nick,
  mine: r.created_by === me, version: r.version,
});

async function memosBetween(from: string, to: string, me: string): Promise<Memo[]> {
  const rows = await query<MemoRow>(
    `select m.id, ${D("m.memo_date")} as d, m.body, m.created_by, u.nickname as nick, m.version
       from public.calendar_memos m join public.users u on u.id = m.created_by
      where m.memo_date between $1::date and $2::date
      order by m.memo_date, m.created_at`,
    [from, to],
  );
  return rows.map((r) => toMemo(r, me));
}

async function allPeriods(): Promise<Period[]> {
  const rows = await query<{ id: string; s: string; e: string | null; version: number }>(
    `select id, ${D("start_date")} as s, ${D("end_date")} as e, version
       from public.period_records order by start_date`,
  );
  return rows.map((r) => ({ id: r.id, start: r.s, end: r.e, version: r.version }));
}

async function detailsBetween(from: string, to: string): Promise<DayDetail[]> {
  const rows = await query<{ d: string; flow: DayDetail["flow"]; irritability: number | null; symptoms: string[] }>(
    `select ${D("day")} as d, flow, irritability, symptoms from public.period_day_details where day between $1::date and $2::date order by day`,
    [from, to],
  );
  return rows.map((r) => ({ date: r.d, flow: r.flow, irritability: r.irritability, symptoms: r.symptoms }));
}

async function spottingBetween(from: string, to: string): Promise<Spotting[]> {
  const rows = await query<{ id: string; d: string }>(
    `select id, ${D("spotting_date")} as d from public.period_spotting_records
      where spotting_date between $1::date and $2::date order by spotting_date`,
    [from, to],
  );
  return rows.map((r) => ({ id: r.id, date: r.d }));
}

/** 予測は生理の開始日だけから計算する。不正出血・少量出血の記録は使わない。 */
function summarize(periods: Period[], today: string): { cycle: CycleInfo; averagePeriod: number | null } {
  return {
    cycle: predictCycle(periods.map((p) => p.start), today),
    averagePeriod: averagePeriodDays(periods.map((p) => ({ start: p.start, end: p.end }))),
  };
}

export async function getCalendar(user: AuthUser, month: string) {
  if (!isValidMonth(month)) throw new ApiError("bad_request", "月の指定が正しくありません");
  const from = gridStart(month);
  const to = addDays(from, 41);
  const today = jstToday();
  const [memos, periods, spotting, details] = await Promise.all([
    memosBetween(from, to, user.id), allPeriods(), spottingBetween(from, to), detailsBetween(from, to),
  ]);
  const { cycle, averagePeriod } = summarize(periods, today);
  return {
    month, from, to, today, canEdit: user.role === "admin",
    memos,
    periods: periods.filter((p) => p.start <= to && (p.end ?? "9999-12-31") >= from),
    spotting, details, cycle, averagePeriod,
  };
}

export async function getCycle(user: AuthUser) {
  const today = jstToday();
  const periods = await allPeriods();
  const spotting = await spottingBetween("2000-01-01", "2100-12-31");
  const { cycle, averagePeriod } = summarize(periods, today);
  return {
    today, canEdit: user.role === "admin",
    periods: [...periods].reverse(), spotting: [...spotting].reverse(), cycle, averagePeriod,
  };
}

// ---------- メモ（2人とも操作できる） ----------
function checkBody(body: string): string {
  const n = memoLength(body);
  if (n < 1) throw new ApiError("bad_request", "メモを入力してください");
  if (n > 100) throw new ApiError("bad_request", "メモは100文字以内にしてください");
  return body.trim();
}

async function getMemo(id: string, me: string): Promise<Memo | null> {
  assertId(id);
  const rows = await query<MemoRow>(
    `select m.id, ${D("m.memo_date")} as d, m.body, m.created_by, u.nickname as nick, m.version
       from public.calendar_memos m join public.users u on u.id = m.created_by where m.id = $1`,
    [id],
  );
  return rows[0] ? toMemo(rows[0], me) : null;
}

export async function createMemo(user: AuthUser, input: { date: string; body: string }): Promise<Memo> {
  const body = checkBody(input.body);
  const rows = await query<{ id: string }>(
    `insert into public.calendar_memos (memo_date, body, created_by) values ($1, $2, $3) returning id`,
    [input.date, body, user.id],
  );
  return (await getMemo(rows[0].id, user.id))!;
}

export async function updateMemo(
  user: AuthUser, id: string, input: { body: string; expectedVersion: number },
): Promise<Memo> {
  assertId(id);
  const body = checkBody(input.body);
  const rows = await query<{ id: string }>(
    `update public.calendar_memos set body = $2 where id = $1 and version = $3 returning id`,
    [id, body, input.expectedVersion],
  );
  if (!rows[0]) {
    if (!(await getMemo(id, user.id))) throw new ApiError("not_found", "そのメモは見つかりません（削除された可能性があります）");
    throw new ApiError("conflict", "ほかの操作でメモが変更されました。画面を読み込み直してください");
  }
  return (await getMemo(id, user.id))!;
}

export async function deleteMemo(user: AuthUser, id: string): Promise<void> {
  assertId(id);
  const rows = await query(`delete from public.calendar_memos where id = $1 returning id`, [id]);
  if (!rows[0]) throw new ApiError("not_found", "そのメモは見つかりません（すでに削除された可能性があります）");
  void user;
}

// ---------- 生理の記録（管理者だけ） ----------
function checkPeriodDates(start: string, end: string | null): void {
  const today = jstToday();
  if (start > today) throw new ApiError("bad_request", "開始日に未来の日付は入れられません");
  if (end !== null) {
    if (end < start) throw new ApiError("bad_request", "終了日は開始日以降にしてください");
    if (end > today) throw new ApiError("bad_request", "終了日に未来の日付は入れられません");
    if (diffDays(start, end) + 1 > MAX_PERIOD_DAYS)
      throw new ApiError("bad_request", `期間が長すぎます（${MAX_PERIOD_DAYS}日以内）。日付を確認してください`);
  }
}

function mapPeriodError(err: unknown): never {
  const e = err as { code?: string; constraint?: string };
  if (e?.code === "23P01" || (e?.code === "23505" && e.constraint === "period_records_start_unique"))
    throw new ApiError(
      "conflict",
      "ほかの生理の記録と期間が重なっています。終了日が未入力の記録がある場合は、先に終了日を入れてください",
    );
  throw err;
}

export async function createPeriod(user: AuthUser, input: { start: string; end: string | null }): Promise<Period> {
  assertAdmin(user);
  checkPeriodDates(input.start, input.end);
  try {
    const rows = await query<{ id: string; version: number }>(
      `insert into public.period_records (start_date, end_date, created_by) values ($1, $2, $3) returning id, version`,
      [input.start, input.end, user.id],
    );
    return { id: rows[0].id, start: input.start, end: input.end, version: rows[0].version };
  } catch (err) {
    return mapPeriodError(err);
  }
}

export async function updatePeriod(
  user: AuthUser, id: string, input: { start: string; end: string | null; expectedVersion: number },
): Promise<Period> {
  assertAdmin(user);
  assertId(id);
  checkPeriodDates(input.start, input.end);
  try {
    const rows = await query<{ version: number }>(
      `update public.period_records set start_date = $2, end_date = $3
        where id = $1 and version = $4 returning version`,
      [id, input.start, input.end, input.expectedVersion],
    );
    if (!rows[0]) {
      const ex = await query(`select 1 from public.period_records where id = $1`, [id]);
      if (!ex[0]) throw new ApiError("not_found", "その記録は見つかりません（削除された可能性があります）");
      throw new ApiError("conflict", "ほかの操作で記録が変更されました。画面を読み込み直してください");
    }
    return { id, start: input.start, end: input.end, version: rows[0].version };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    return mapPeriodError(err);
  }
}

export async function deletePeriod(user: AuthUser, id: string): Promise<void> {
  assertAdmin(user);
  assertId(id);
  const rows = await query(`delete from public.period_records where id = $1 returning id`, [id]);
  if (!rows[0]) throw new ApiError("not_found", "その記録は見つかりません（すでに削除された可能性があります）");
}

// ---------- 不正出血・少量出血（管理者だけ。予測には使わない） ----------
export async function createSpotting(user: AuthUser, input: { date: string }): Promise<Spotting> {
  assertAdmin(user);
  if (input.date > jstToday()) throw new ApiError("bad_request", "未来の日付は入れられません");
  try {
    const rows = await query<{ id: string }>(
      `insert into public.period_spotting_records (spotting_date, created_by) values ($1, $2) returning id`,
      [input.date, user.id],
    );
    return { id: rows[0].id, date: input.date };
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new ApiError("conflict", "その日はすでに記録されています");
    throw err;
  }
}

export async function deleteSpotting(user: AuthUser, id: string): Promise<void> {
  assertAdmin(user);
  assertId(id);
  const rows = await query(`delete from public.period_spotting_records where id = $1 returning id`, [id]);
  if (!rows[0]) throw new ApiError("not_found", "その記録は見つかりません（すでに削除された可能性があります）");
}


// ---------- 生理の日ごとの記録（管理者だけ）：その日を「生理」にする／やめる、と、その日の詳細 ----------
export async function setPeriodDay(
  user: AuthUser,
  input: { date: string; on: boolean; flow?: DayDetail["flow"]; irritability?: number | null; symptoms?: string[] },
): Promise<void> {
  assertAdmin(user);
  const today = jstToday();
  if (input.date > today) throw new ApiError("bad_request", "未来の日付には生理の記録を入れられません");
  const d = input.date;
  await withTx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(7731)`);
    const rows = (await tx.query<{ id: string; s: string; e: string | null }>(
      `select id, ${D("start_date")} as s, ${D("end_date")} as e from public.period_records order by start_date`,
    ));
    const eff = (r: { e: string | null }) => r.e ?? today;
    const cur = rows.find((r) => d >= r.s && d <= eff(r));
    if (input.on) {
      if (!cur) {
        const before = rows.find((r) => r.e !== null && addDays(r.e, 1) === d);
        const after = rows.find((r) => r.s === addDays(d, 1));
        const len = (a: string, b: string | null) => diffDays(a, b ?? today) + 1;
        if (before && after) {
          if (len(before.s, after.e) > MAX_PERIOD_DAYS) throw new ApiError("bad_request", `期間が長すぎます（${MAX_PERIOD_DAYS}日以内）`);
          await tx.query(`delete from public.period_records where id = $1`, [after.id]);
          await tx.query(`update public.period_records set end_date = $2 where id = $1`, [before.id, after.e]);
        } else if (before) {
          if (len(before.s, d) > MAX_PERIOD_DAYS) throw new ApiError("bad_request", `期間が長すぎます（${MAX_PERIOD_DAYS}日以内）`);
          await tx.query(`update public.period_records set end_date = $2 where id = $1`, [before.id, d]);
        } else if (after) {
          if (len(d, after.e) > MAX_PERIOD_DAYS) throw new ApiError("bad_request", `期間が長すぎます（${MAX_PERIOD_DAYS}日以内）`);
          await tx.query(`update public.period_records set start_date = $2 where id = $1`, [after.id, d]);
        } else {
          await tx.query(`insert into public.period_records (start_date, end_date, created_by) values ($1, $1, $2)`, [d, user.id]);
        }
      }
      const symptoms = (input.symptoms ?? []).filter((x, i, a) => (SYMPTOMS as readonly string[]).includes(x) && a.indexOf(x) === i);
      await tx.query(
        `insert into public.period_day_details (day, flow, irritability, symptoms, updated_by) values ($1, $2, $3, $4, $5)
         on conflict (day) do update set flow = excluded.flow, irritability = excluded.irritability, symptoms = excluded.symptoms, updated_by = excluded.updated_by, updated_at = now()`,
        [d, input.flow ?? null, input.irritability ?? null, symptoms, user.id],
      );
    } else {
      if (cur) {
        const e = eff(cur);
        if (cur.s === d && e === d) await tx.query(`delete from public.period_records where id = $1`, [cur.id]);
        else if (cur.s === d) await tx.query(`update public.period_records set start_date = $2 where id = $1`, [cur.id, addDays(d, 1)]);
        else if (e === d) await tx.query(`update public.period_records set end_date = $2 where id = $1`, [cur.id, addDays(d, -1)]);
        else {
          await tx.query(`update public.period_records set end_date = $2 where id = $1`, [cur.id, addDays(d, -1)]);
          await tx.query(`insert into public.period_records (start_date, end_date, created_by) values ($1, $2, $3)`, [addDays(d, 1), cur.e, user.id]);
        }
      }
      await tx.query(`delete from public.period_day_details where day = $1`, [d]);
    }
  });
}
