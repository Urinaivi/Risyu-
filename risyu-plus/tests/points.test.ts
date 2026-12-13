import { describe, expect, it } from "vitest";
import { awardsFor, currentStreak, pointsForStreak, weekDays, weekStartOf } from "@/lib/points";

describe("ポイカツの計算式", () => {
  it("獲得ポイント = 100 + 10 × (連続日数 − 1)。8日目以降も続く", () => {
    expect([1, 2, 3, 4, 5, 7, 8, 9, 10, 30].map(pointsForStreak)).toEqual([100, 110, 120, 130, 140, 160, 170, 180, 190, 390]);
    expect([0, -1, 1.5].map(pointsForStreak)).toEqual([0, 0, 0]);
  });
  it("週は月曜はじまり（日曜は前の月曜の週）", () => {
    expect(weekStartOf("2026-12-14")).toBe("2026-12-14"); // 月
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14"); // 日
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // 日
    expect(weekStartOf("2026-12-10")).toBe("2026-12-07"); // 木
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });
  it("連続は週や月をまたいで続き、1日あくとリセットされる", () => {
    const a = awardsFor(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-03", "2027-01-04"]);
    expect([...a.values()].map((v) => v.streak)).toEqual([1, 2, 3, 1, 2]);
    expect(a.get("2027-01-04")?.points).toBe(110);
    expect(awardsFor(["2026-12-01", "2026-12-01"]).size).toBe(1);
  });
  it("今日まだ押していなくても、昨日までの連続は切れない。昨日も無ければ0", () => {
    expect(currentStreak(["2026-12-11", "2026-12-12"], "2026-12-13")).toBe(2);
    expect(currentStreak(["2026-12-11", "2026-12-12", "2026-12-13"], "2026-12-13")).toBe(3);
    expect(currentStreak(["2026-12-11"], "2026-12-13")).toBe(0);
    expect(currentStreak([], "2026-12-13")).toBe(0);
  });
});
