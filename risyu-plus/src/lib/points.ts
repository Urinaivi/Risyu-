import { addDays, dayNumber, weekday } from "./date";

// 我らのポイカツの計算（画面でもサーバーでも同じ式を使う）。日付は日本時間の "YYYY-MM-DD"。

export const BASE_POINTS = 100;
export const STEP_POINTS = 10;

/** 連続クリア N 日目で獲得するポイント：100 + 10 × (N − 1)。8日目以降も続く */
export function pointsForStreak(streak: number): number {
  if (!Number.isInteger(streak) || streak < 1) return 0;
  return BASE_POINTS + STEP_POINTS * (streak - 1);
}

/** その日を含む週の、月曜日の日付 */
export function weekStartOf(day: string): string {
  const dow = weekday(day); // 0=日 … 6=土
  return addDays(day, -((dow + 6) % 7));
}

export function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** クリアした日の一覧から、日ごとの「連続何日目か」と獲得ポイントを求める */
export function awardsFor(clearedDays: Iterable<string>): Map<string, { streak: number; points: number }> {
  const sorted = [...new Set(clearedDays)].sort();
  const out = new Map<string, { streak: number; points: number }>();
  let prev: number | null = null;
  let streak = 0;
  for (const d of sorted) {
    const n = dayNumber(d);
    streak = prev !== null && n === prev + 1 ? streak + 1 : 1;
    out.set(d, { streak, points: pointsForStreak(streak) });
    prev = n;
  }
  return out;
}

/** いまの連続日数。今日まだ押していなくても、昨日までの連続は切れない */
export function currentStreak(clearedDays: Iterable<string>, today: string): number {
  const a = awardsFor(clearedDays);
  const t = a.get(today);
  if (t) return t.streak;
  return a.get(addDays(today, -1))?.streak ?? 0;
}
