import { describe, expect, it } from "vitest";
import { calcGas, calcSplit, debtStatus, parseTenths } from "@/lib/money-calc";

describe("ガソリン代（設計書の例）", () => {
  const base = { distanceTenths: 1000, efficiencyTenths: 150, priceTenths: 1700 };
  it("100km・15km/L・170円/L → 総額1,133円。端数の負担者が567円、もう一人が566円", () => {
    const acc = calcGas({ ...base, bearer: "accountant" });
    expect(acc.total).toBe(1133);
    expect(acc.repay).toBe(566); // 会計者が567円を負担 → 返す額は566円
    expect(calcGas({ ...base, bearer: "other" }).repay).toBe(567);
    expect(acc.usageHundredths).toBe(667);
  });
  it("四捨五入は最後に1回だけ（0.5は切り上げ）", () => {
    // 10km ÷ 20km/L × 101円 = 50.5 → 51
    expect(calcGas({ distanceTenths: 100, efficiencyTenths: 200, priceTenths: 1010, bearer: "other" }).total).toBe(51);
    // 10km ÷ 20km/L × 100円 = 50
    expect(calcGas({ distanceTenths: 100, efficiencyTenths: 200, priceTenths: 1000, bearer: "other" }).total).toBe(50);
  });
  it("小数第1位の入力でも誤差が出ない（0.1の誤差を避ける）", () => {
    // 33.3km ÷ 11.1km/L × 150.3円 = 3.0 × 150.3 = 450.9 → 451
    expect(calcGas({ distanceTenths: 333, efficiencyTenths: 111, priceTenths: 1503, bearer: "other" }).total).toBe(451);
  });
  it("上限でも整数が壊れない", () => {
    const r = calcGas({ distanceTenths: 1_000_000, efficiencyTenths: 1, priceTenths: 100_000, bearer: "other" });
    expect(Number.isSafeInteger(r.total)).toBe(true);
    expect(r.total).toBe(10_000_000_000); // 100000km ÷ 0.1km/L × 10000円（サーバーは10億円超を拒否する）
  });
  it("返す額が0円になる場合がある（総額1円で会計者が端数を負担）", () => {
    expect(calcGas({ distanceTenths: 10, efficiencyTenths: 10, priceTenths: 10, bearer: "accountant" }).repay).toBe(0);
  });
});

describe("割り勘（設計書の例）", () => {
  it("3,501円：負担は1,751円と1,750円", () => {
    const r = calcSplit(3501, 0, "A");
    expect([r.shareA, r.shareB]).toEqual([1751, 1750]);
    expect(r.needed && r.amount).toBe(1750);
  });
  it("3,000円と2,000円 → 二人目が一人目へ500円", () => {
    const r = calcSplit(3000, 2000, "A");
    expect(r).toMatchObject({ needed: true, creditor: "A", amount: 500 });
  });
  it("一人目が1,001円：一人目が端数を負担すれば500円、二人目なら501円", () => {
    expect(calcSplit(1001, 0, "A")).toMatchObject({ creditor: "A", amount: 500 });
    expect(calcSplit(1001, 0, "B")).toMatchObject({ creditor: "A", amount: 501 });
  });
  it("二人目が多く会計した場合は二人目が受け取る側", () => {
    expect(calcSplit(1000, 3000, "A")).toMatchObject({ creditor: "B", amount: 1000 });
  });
  it("差がなければ精算は不要", () => {
    expect(calcSplit(1500, 1500, "A").needed).toBe(false);
    expect(calcSplit(1001, 1000, "A").needed).toBe(false); // 合計2001：Aが1001を負担 → 差0
  });
  it("負担額の合計は常に会計額の合計と一致する（総当たり）", () => {
    for (let a = 0; a < 40; a++) for (let b = 0; b < 40; b++) for (const who of ["A", "B"] as const) {
      const r = calcSplit(a, b, who);
      expect(r.shareA + r.shareB).toBe(a + b);
      if (r.needed) expect(r.amount).toBeGreaterThan(0);
    }
  });
});

describe("入力・状態", () => {
  it("小数第1位までの数値だけ受け付ける", () => {
    expect(parseTenths("12.5", 100)).toBe(125);
    expect(parseTenths("12", 100)).toBe(120);
    expect(parseTenths("０．５", 100)).toBe(5);
    expect(parseTenths("12.55", 100)).toBeNull();
    expect(parseTenths("-1", 100)).toBeNull();
    expect(parseTenths("1e3", 100)).toBeNull();
    expect(parseTenths("0", 100)).toBeNull();
    expect(parseTenths("100.1", 100)).toBeNull();
    expect(parseTenths("100", 100)).toBe(1000);
    expect(parseTenths("", 100)).toBeNull();
  });
  it("状態", () => {
    expect(debtStatus(1000, 1000)).toBe("unsettled");
    expect(debtStatus(1000, 400)).toBe("partial");
    expect(debtStatus(1000, 0)).toBe("settled");
  });
});
