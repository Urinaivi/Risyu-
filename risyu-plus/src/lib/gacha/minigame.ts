// ミニゲーム「ほしキャッチ」の決まりごと（画面とサーバーで同じ式を使う）
export const ROUNDS = 20;
export const STEP_MS = 1500;     // 次の光までの間隔
export const SHOW_MS = 1100;     // 光っている時間
export const CELLS = 12;         // 3×4 マス
export const MIN_REACT_MS = 120; // これより速い記録は、ありえないので無効
export const MAX_PLAYS = 3;
export const MAX_PLAY_TICKETS = 10;
export const WIN_BONUS = 30;

/** 日付から、その日の並び（どのマスが光るか）を作る。同じ日なら、だれがやっても同じ */
export function targetsFor(day: string): number[] {
  let h = 1779033703 ^ day.length;
  for (let i = 0; i < day.length; i++) { h = Math.imul(h ^ day.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let s = (h ^ 0x9e3779b9) >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    let c = Math.floor(rnd() * CELLS);
    if (i > 0 && c === out[i - 1]) c = (c + 1 + Math.floor(rnd() * (CELLS - 1))) % CELLS;   // 同じマスが続かないように
    out.push(c);
  }
  return out;
}

export type Hit = { i: number; cell: number; ms: number };
export const hitPoints = (ms: number) => 10 + Math.round(10 * (1 - ms / SHOW_MS));
export function scoreOf(day: string, hits: Hit[]): number {
  const t = targetsFor(day);
  const seen = new Set<number>();
  let score = 0;
  for (const h of hits) {
    if (!Number.isInteger(h.i) || h.i < 0 || h.i >= ROUNDS || seen.has(h.i)) continue;
    if (h.cell !== t[h.i] || !Number.isFinite(h.ms) || h.ms < MIN_REACT_MS || h.ms > SHOW_MS) continue;
    seen.add(h.i); score += hitPoints(h.ms);
  }
  return score;
}
export const ticketsForScore = (score: number) => Math.min(MAX_PLAY_TICKETS, Math.floor(score / 40));

