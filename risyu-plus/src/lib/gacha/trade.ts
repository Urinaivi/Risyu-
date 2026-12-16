import type { Rarity } from "./engine";

/** 売ったときにもらえるチケット（1個あたり） */
export const SALE_PRICE: Record<Rarity, number> = { N: 5, R: 10, SR: 20, SSR: 50, SECRET: 100 };
export const MAX_LINES = 12;     // 1回の売却・1回の交換で、片側に並べられる種類の数
export const MAX_QTY = 99;
