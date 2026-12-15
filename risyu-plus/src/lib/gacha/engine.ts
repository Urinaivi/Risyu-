// 抽選エンジン：DB・画面に依存しない純関数（Gacha Lab から移植）。乱数は差し替えできるので、テストで固定できる。
export type Rarity = "N" | "R" | "SR" | "SSR" | "SECRET";
export const RARITIES: Rarity[] = ["N", "R", "SR", "SSR", "SECRET"];
export const RARITY_ORDER: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3, SECRET: 4 };

export type Category =
  | "back_hair" | "front_hair" | "eyes" | "mouth" | "cheek" | "top" | "bottom"
  | "onepiece" | "shoes" | "hair_acc" | "acc";
export const CATEGORIES: Category[] = ["back_hair", "front_hair", "eyes", "mouth", "cheek", "top", "bottom", "onepiece", "shoes", "hair_acc", "acc"];

export type Item = { id: string; themeId: string; name: string; category: Category; rarity: Rarity };
export type RateTable = Record<Rarity, number>;
export type Rates = { normal: RateTable; guaranteed: RateTable }; // guaranteed = 10連最終枠（R以上）
export type Rng = () => number; // [0,1)

export const PRICE_SINGLE = 100;
export const PRICE_TEN = 900;
export const PITY_LIMIT = 100;
/** ダブり1個あたりの返還チケット */
export const DUPLICATE_TICKETS: Record<Rarity, number> = { N: 10, R: 20, SR: 50, SSR: 200, SECRET: 500 };

export const DEFAULT_RATES: Rates = {
  normal: { N: 60, R: 28, SR: 8.9, SSR: 3, SECRET: 0.1 },
  guaranteed: { N: 0, R: 80, SR: 16.8, SSR: 3, SECRET: 0.2 },
};

export const ratesTotal = (t: RateTable): number => RARITIES.reduce((s, r) => s + t[r], 0);
/** 合計が100%でなければ保存できない */
export const ratesValid = (t: RateTable): boolean =>
  RARITIES.every((r) => Number.isFinite(t[r]) && t[r] >= 0) && Math.abs(ratesTotal(t) - 100) < 1e-6;

export const secureRng: Rng = () => {
  const b = new Uint32Array(2);
  crypto.getRandomValues(b);
  return (b[0] * 2 ** 21 + (b[1] >>> 11)) / 2 ** 53;
};

export type Guarantee = "none" | "rplus" | "pity";
export type Pull = { item: Item; guarantee: Guarantee; ssrKind: "normal" | "pity" | null };

function pickRarity(table: RateTable, available: Set<Rarity>, rng: Rng, min: Rarity | null): Rarity {
  const ok = (r: Rarity) => available.has(r) && (!min || RARITY_ORDER[r] >= RARITY_ORDER[min]);
  const cand = RARITIES.filter((r) => ok(r) && table[r] > 0);
  // 設定に当てはまるレアリティの品が無いときは、ある品の中から均等に選ぶ
  let pool = cand.length ? cand : RARITIES.filter(ok);
  if (!pool.length && available.size) pool = RARITIES.filter((r) => available.has(r));
  if (!pool.length) throw new Error("no_items");
  const w = pool.map((r) => (cand.length ? table[r] : 1));
  let x = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x < 0) return pool[i]; }
  return pool[pool.length - 1];
}

/**
 * 1回分の抽選。pityCount は「前回の確定SSR以降に引いた回数」（全テーマ共通）。
 * - 100回目はSSR確定。リセットされるのはそのときだけ（通常のSSRではリセットしない）。
 * - 10連の最終枠はR以上確定。SSR確定と重なったらSSR確定が優先。
 */
export function drawOne(items: Item[], rates: Rates, rng: Rng, state: { pityCount: number; lastSlotOfTen: boolean }) {
  const by = new Map<Rarity, Item[]>();
  for (const it of items) by.set(it.rarity, [...(by.get(it.rarity) ?? []), it]);
  const available = new Set(by.keys());
  const n = state.pityCount + 1;
  let rarity: Rarity;
  let guarantee: Guarantee = "none";
  if (n >= PITY_LIMIT) {
    guarantee = "pity";
    rarity = available.has("SSR") ? "SSR" : pickRarity(rates.guaranteed, available, rng, "SSR");
  } else if (state.lastSlotOfTen) {
    guarantee = "rplus";
    rarity = pickRarity(rates.guaranteed, available, rng, "R");
  } else {
    rarity = pickRarity(rates.normal, available, rng, null);
  }
  const pool = by.get(rarity)!;
  const item = pool[Math.floor(rng() * pool.length)];
  const ssrKind = rarity === "SSR" ? (guarantee === "pity" ? "pity" : "normal") : null;
  return { pull: { item, guarantee, ssrKind } as Pull, pityCount: guarantee === "pity" ? 0 : n };
}

export function drawMany(items: Item[], rates: Rates, rng: Rng, count: 1 | 10, pityCount: number) {
  const pulls: Pull[] = [];
  let p = pityCount;
  for (let i = 0; i < count; i++) {
    const r = drawOne(items, rates, rng, { pityCount: p, lastSlotOfTen: count === 10 && i === 9 });
    pulls.push(r.pull);
    p = r.pityCount;
  }
  return { pulls, pityCount: p };
}
