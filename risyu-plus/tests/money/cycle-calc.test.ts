import { describe, expect, it } from "vitest";
import { averagePeriodDays, predictCycle } from "@/lib/cycle-calc";
import { addDays, diffDays, gridStart, isValidDate, isValidMonth, jstToday, shiftMonth, weekday } from "@/lib/date";

describe("日付の計算", () => {
  it("加算・差・曜日・うるう年・月またぎ", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-01-01", "2026-12-31")).toBe(364);
    expect(weekday("2026-12-03")).toBe(4); // 木曜
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2024-02-29")).toBe(true);
    expect(isValidMonth("2026-13")).toBe(false);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(gridStart("2026-12")).toBe("2026-11-29"); // 12/1 は火曜 → 日曜の 11/29 から
  });
  it("今日の日付は日本時間で決まる（UTC 15:30 は日本では翌日）", () => {
    expect(jstToday(new Date("2026-12-02T15:30:00Z"))).toBe("2026-12-03");
    expect(jstToday(new Date("2026-12-02T14:59:00Z"))).toBe("2026-12-02");
  });
});

const starts = (...days: number[]) => days.reduce<string[]>((acc, d) => [...acc, addDays(acc.length ? acc[acc.length - 1] : "2026-01-01", d)], []).slice(0);

describe("生理予測", () => {
  it("開始日が0〜2件（周期0〜1個）は予測しない", () => {
    expect(predictCycle([], "2026-12-03").status).toBe("none");
    expect(predictCycle(["2026-11-01"], "2026-12-03").status).toBe("none");
    const two = predictCycle(["2026-10-01", "2026-10-29"], "2026-12-03");
    expect(two.status).toBe("none");
    expect(two.nextStart).toBeNull();
    expect(two.ovulation).toBeNull();
  });
  it("開始日が3件（周期2個）は参考値、4件から通常表示", () => {
    const three = predictCycle(["2026-09-03", "2026-10-01", "2026-10-29"], "2026-11-01");
    expect(three.status).toBe("reference");
    expect(three.nextStart).toBe("2026-11-26");
    const four = predictCycle(["2026-08-06", "2026-09-03", "2026-10-01", "2026-10-29"], "2026-11-01");
    expect(four.status).toBe("normal");
  });
  it("次回予定日＝最新の開始日＋平均（四捨五入）、幅は最短〜最長、排卵は14日前、妊娠しやすい時期は排卵の5日前〜1日後", () => {
    // 周期 28, 30, 29 → 平均 29
    const s = ["2026-07-01", "2026-07-29", "2026-08-28", "2026-09-26"];
    const r = predictCycle(s, "2026-10-01");
    expect(r.averageCycle).toBe(29);
    expect(r.nextStart).toBe("2026-10-25");
    expect(r.nextRange).toEqual({ from: "2026-10-24", to: "2026-10-26" });
    expect(r.ovulation).toBe("2026-10-11");
    expect(r.fertile).toEqual({ from: "2026-10-06", to: "2026-10-12" });
    expect(r.uncertain).toBe(false);
    expect(r.overdueDays).toBe(0);
  });
  it("平均の四捨五入：28,29 → 28.5 → 29", () => {
    const r = predictCycle(["2026-06-01", "2026-06-29", "2026-07-28", "2026-08-25", "2026-09-23"], "2026-10-01");
    // 28, 29, 28, 29 → 28.5 → 29
    expect(r.averageCycle).toBe(29);
  });
  it("直近6周期だけを使う（古い周期は無視）", () => {
    // 先頭に40日の周期を置き、その後に28日×6
    const s = starts(0, 40, 28, 28, 28, 28, 28, 28);
    const r = predictCycle(s, "2027-01-01");
    expect(r.cycles).toHaveLength(6);
    expect(r.averageCycle).toBe(28);
    expect(r.shortest).toBe(28);
    expect(r.longest).toBe(28);
  });
  it("15日未満と60日超の周期は計算から外し、確認の案内を出す", () => {
    const r = predictCycle(starts(0, 28, 10, 28, 28, 70, 28), "2027-06-01");
    const excluded = r.cycles.filter((c) => c.excluded).map((c) => c.days);
    expect(excluded).toEqual([10, 70]);
    expect(r.notices).toHaveLength(2);
    expect(r.averageCycle).toBe(28);
    expect(r.usedCount).toBe(4);
  });
  it("外れた値で使える周期が足りなければ予測しない", () => {
    const r = predictCycle(starts(0, 10, 70, 28), "2027-06-01");
    expect(r.status).toBe("none");
    expect(r.notices.length).toBeGreaterThan(0);
  });
  it("最長と最短の差が7日を超える／直近の周期を外した／21〜35日の範囲外 → 「？」と理由", () => {
    const wide = predictCycle(starts(0, 24, 33, 26, 28), "2027-06-01");
    expect(wide.uncertain).toBe(true);
    expect(wide.uncertainReasons.join()).toContain("ばらつき");
    const recent = predictCycle(starts(0, 28, 28, 28, 10), "2027-06-01");
    expect(recent.uncertain).toBe(true);
    expect(recent.uncertainReasons.join()).toContain("直近の周期を計算から外している");
    const out = predictCycle(starts(0, 38, 38, 38), "2027-06-01");
    expect(out.uncertain).toBe(true);
    expect(out.uncertainReasons.join()).toContain("21〜35日の範囲外");
    const ok = predictCycle(starts(0, 28, 28, 28), "2027-06-01");
    expect(ok.uncertain).toBe(false);
  });
  it("7日ちょうどの差は信頼性が低いとはしない（超えたときだけ）", () => {
    const edge = predictCycle(starts(0, 25, 32, 28, 28), "2027-06-01");
    expect(edge.longest! - edge.shortest!).toBe(7);
    expect(edge.uncertain).toBe(false);
  });
  it("予定日を過ぎても次の周期へは自動で進めず、過ぎた日数を出す", () => {
    const s = ["2026-07-01", "2026-07-29", "2026-08-26", "2026-09-23"];
    const r = predictCycle(s, "2026-10-26"); // 予定日 10/21
    expect(r.nextStart).toBe("2026-10-21");
    expect(r.overdueDays).toBe(5);
    expect(predictCycle(s, "2026-10-21").overdueDays).toBe(0);
  });
  it("同じ開始日の重複や並び順の違いに影響されない", () => {
    const a = predictCycle(["2026-09-23", "2026-07-01", "2026-08-26", "2026-07-29", "2026-07-29"], "2026-10-01");
    const b = predictCycle(["2026-07-01", "2026-07-29", "2026-08-26", "2026-09-23"], "2026-10-01");
    expect(a).toEqual(b);
  });
});

describe("平均の生理期間", () => {
  it("終了日がある直近6件。開始日と終了日の両方を数える", () => {
    expect(averagePeriodDays([{ start: "2026-10-01", end: "2026-10-05" }])).toBe(5);
    expect(averagePeriodDays([{ start: "2026-10-01", end: "2026-10-05" }, { start: "2026-09-01", end: "2026-09-04" }])).toBe(5); // 4.5 → 5
    expect(averagePeriodDays([{ start: "2026-10-01", end: null }])).toBeNull();
    expect(averagePeriodDays([])).toBeNull();
    const many = Array.from({ length: 8 }, (_, i) => ({ start: addDays("2026-01-01", i * 30), end: addDays("2026-01-01", i * 30 + (i < 2 ? 9 : 3)) }));
    expect(averagePeriodDays(many)).toBe(4); // 新しい6件は全部4日間（古い2件の10日間は含めない）
  });
});
