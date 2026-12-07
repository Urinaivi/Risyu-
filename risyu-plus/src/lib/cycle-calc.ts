import { addDays, diffDays } from "./date";

// 生理予測。過去の「開始日」だけから計算する目安で、医学的な確定情報ではない。
// 件数や日数のしきい値は、このアプリの設計案（STEP 2 設計書）による。
export const CYCLE_MIN_DAYS = 15; // これ未満は記録漏れなどの可能性があり、計算から外す
export const CYCLE_MAX_DAYS = 60; // これを超える周期も外す
export const CYCLE_TYPICAL_MIN = 21; // 一般的な周期の範囲（これを外れると目安の信頼性が低い）
export const CYCLE_TYPICAL_MAX = 35;
export const SPREAD_LIMIT = 7; // 最長と最短の差がこれを超えると信頼性が低い
export const CYCLES_USED = 6; // 直近6周期まで
export const LUTEAL_DAYS = 14; // 排卵予定日は次回予定日の14日前

export const DISCLAIMER =
  "過去の記録からの推定です。医学的な確定情報ではなく、外れることがあります。避妊や妊娠の判定には使えません。表示がない日も、妊娠しないという意味ではありません。";

export type CycleEntry = { from: string; to: string; days: number; excluded: boolean };

export type CycleInfo = {
  /** none：予測しない / reference：参考値（記録が少ない）/ normal：通常表示 */
  status: "none" | "reference" | "normal";
  /** 直近の周期（新しい順ではなく古い順）。外れた値も含む */
  cycles: CycleEntry[];
  usedCount: number;
  averageCycle: number | null;
  shortest: number | null;
  longest: number | null;
  /** 記録漏れの確認などの案内 */
  notices: string[];
  nextStart: string | null;
  nextRange: { from: string; to: string } | null;
  overdueDays: number; // 予定日を過ぎた日数（過ぎていなければ 0）
  ovulation: string | null;
  fertile: { from: string; to: string } | null;
  /** 排卵と妊娠しやすい時期の目安に「？」を付けるか */
  uncertain: boolean;
  uncertainReasons: string[];
};

export type PeriodSpan = { start: string; end: string | null };

/** 平均の生理期間（日）。終了日がある直近6件。開始日と終了日の両方を数える */
export function averagePeriodDays(periods: PeriodSpan[]): number | null {
  const done = periods
    .filter((p): p is { start: string; end: string } => p.end !== null)
    .sort((a, b) => (a.start < b.start ? 1 : -1))
    .slice(0, 6);
  if (done.length === 0) return null;
  return Math.round(done.reduce((s, p) => s + diffDays(p.start, p.end) + 1, 0) / done.length);
}

export function predictCycle(startDates: string[], today: string): CycleInfo {
  const starts = [...new Set(startDates)].sort();
  const intervals: CycleEntry[] = [];
  for (let i = 1; i < starts.length; i++) {
    const days = diffDays(starts[i - 1], starts[i]);
    intervals.push({ from: starts[i - 1], to: starts[i], days, excluded: days < CYCLE_MIN_DAYS || days > CYCLE_MAX_DAYS });
  }
  const cycles = intervals.slice(-CYCLES_USED);
  const used = cycles.filter((c) => !c.excluded);
  const notices: string[] = [];
  for (const c of cycles.filter((x) => x.excluded)) {
    notices.push(`${c.from} から ${c.to} は ${c.days}日で、計算から外しました。記録漏れや入力ミスがないか確認してください。`);
  }

  const base: CycleInfo = {
    status: "none", cycles, usedCount: used.length, averageCycle: null, shortest: null, longest: null, notices,
    nextStart: null, nextRange: null, overdueDays: 0, ovulation: null, fertile: null, uncertain: false, uncertainReasons: [],
  };
  if (used.length <= 1) return base;

  const lens = used.map((c) => c.days);
  const average = Math.round(lens.reduce((s, n) => s + n, 0) / lens.length);
  const shortest = Math.min(...lens), longest = Math.max(...lens);
  const latest = starts[starts.length - 1];
  const nextStart = addDays(latest, average);
  const ovulation = addDays(nextStart, -LUTEAL_DAYS);

  const reasons: string[] = [];
  if (longest - shortest > SPREAD_LIMIT) reasons.push(`周期のばらつきが大きい（${shortest}〜${longest}日）`);
  if (cycles[cycles.length - 1].excluded) reasons.push("直近の周期を計算から外している");
  if (lens.some((n) => n < CYCLE_TYPICAL_MIN || n > CYCLE_TYPICAL_MAX))
    reasons.push(`周期が${CYCLE_TYPICAL_MIN}〜${CYCLE_TYPICAL_MAX}日の範囲外のものがある`);

  return {
    ...base,
    status: used.length === 2 ? "reference" : "normal",
    averageCycle: average, shortest, longest,
    nextStart,
    nextRange: { from: addDays(latest, shortest), to: addDays(latest, longest) },
    overdueDays: Math.max(0, diffDays(nextStart, today)),
    ovulation,
    fertile: { from: addDays(ovulation, -5), to: addDays(ovulation, 1) },
    uncertain: reasons.length > 0,
    uncertainReasons: reasons,
  };
}
