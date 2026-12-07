// お金の計算（画面にもサーバーにも依存しない純粋な関数）。金額はすべて整数の円。

/** 小数第1位までの文字列（例 "12.5"）を10倍した整数にする。範囲外・形式違いは null */
export function parseTenths(input: string, maxValue: number): number | null {
  const s = input.trim().normalize("NFKC");
  if (!/^\d{1,7}(\.\d)?$/.test(s)) return null;
  const [int, frac = "0"] = s.split(".");
  const tenths = Number(int) * 10 + Number(frac);
  if (tenths <= 0 || tenths > maxValue * 10) return null;
  return tenths;
}

export const GAS_LIMITS = { distanceKm: 100_000, kmPerLiter: 100, yenPerLiter: 10_000 } as const;

export function tenthsToText(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

export type GasInput = {
  /** 距離（km）を10倍した整数 */
  distanceTenths: number;
  /** 燃費（km/L）を10倍した整数 */
  efficiencyTenths: number;
  /** 単価（円/L）を10倍した整数 */
  priceTenths: number;
  /** 端数を負担する人：会計者か、もう一人か */
  bearer: "accountant" | "other";
};

/**
 * ガソリン代。総額 T = 距離 ÷ 燃費 × 単価 を、整数のまま計算して最後に1回だけ四捨五入する。
 * 返す額：端数の負担者が会計者なら T÷2 の切り捨て、もう一人なら切り上げ。
 */
export function calcGas(i: GasInput): { total: number; repay: number; usageHundredths: number } {
  // T = (d10 / e10) * (p10 / 10) = d10 * p10 / (e10 * 10)
  const num = i.distanceTenths * i.priceTenths;
  const den = i.efficiencyTenths * 10;
  const total = Math.floor((2 * num + den) / (2 * den)); // 四捨五入（半分は切り上げ）
  const half = Math.floor(total / 2);
  const repay = i.bearer === "accountant" ? half : total - half;
  // 使用量(L) = d10 / e10。表示用で、金額の計算には使わない
  const usageHundredths = Math.floor((2 * i.distanceTenths * 100 + i.efficiencyTenths) / (2 * i.efficiencyTenths));
  return { total, repay, usageHundredths };
}

export type SplitResult =
  | { needed: false; total: number; shareA: number; shareB: number }
  | { needed: true; total: number; shareA: number; shareB: number; creditor: "A" | "B"; amount: number };

/**
 * 割り勘。二人の会計額の合計を半分にし、端数は負担者に足す。
 * 会計額が本来の負担額より多い側が、差額を受け取る（記録上の会計者）。
 */
export function calcSplit(amountA: number, amountB: number, bearer: "A" | "B"): SplitResult {
  const total = amountA + amountB;
  const half = Math.floor(total / 2);
  const rest = total % 2;
  const shareA = half + (bearer === "A" ? rest : 0);
  const shareB = total - shareA;
  const net = amountA - shareA; // 正なら B が A へ返す
  if (net === 0) return { needed: false, total, shareA, shareB };
  return { needed: true, total, shareA, shareB, creditor: net > 0 ? "A" : "B", amount: Math.abs(net) };
}

export type DebtStatus = "unsettled" | "partial" | "settled";

export function debtStatus(amount: number, remaining: number): DebtStatus {
  if (remaining <= 0) return "settled";
  if (remaining === amount) return "unsettled";
  return "partial";
}

export const STATUS_LABEL: Record<DebtStatus, string> = {
  unsettled: "未精算",
  partial: "一部精算済み",
  settled: "精算済み",
};

export function formatYen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}
