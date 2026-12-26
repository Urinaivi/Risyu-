// ミニゲームの決まりごと（画面とサーバーで同じ式を使う）。3種類：ほしキャッチ／おぼえてタップ／ぴったりストップ
export type GameKey = "catch" | "memory" | "timing";
export const GAME_KEYS: GameKey[] = ["catch", "memory", "timing"];
export const GAMES: Record<GameKey, { label: string; icon: string; rule: string }> = {
  catch: { label: "ほしキャッチ", icon: "⭐", rule: "光った ⭐ をすばやくタッチ！ 💣 をさわると減点。だんだん速くなるよ" },
  memory: { label: "おぼえてタップ", icon: "🧠", rule: "光った順番をおぼえて、同じ順にタッチ。1回まちがえたら終わり。10段階まであるよ" },
  timing: { label: "ぴったりストップ", icon: "🎯", rule: "動くバーを、ねらいの場所でタッチ！ あとになるほど速く、ねらいも小さくなるよ" },
};
export const CELLS_BY_GAME: Record<GameKey, number> = { catch: 12, memory: 9, timing: 0 };

// ---- 1日の回数・チケット（管理者が変えられる）----
export type GameCfg = { perTicket: number; maxTickets: number };
export type MgConfig = { maxPlays: number; winBonus: number; games: Record<GameKey, GameCfg> };
export const DEFAULT_CONFIG: MgConfig = {
  maxPlays: 3, winBonus: 30,
  games: { catch: { perTicket: 60, maxTickets: 10 }, memory: { perTicket: 60, maxTickets: 10 }, timing: { perTicket: 25, maxTickets: 10 } },
};
export const ticketsForScore = (cfg: GameCfg, score: number) => cfg.perTicket < 1 ? 0 : Math.min(cfg.maxTickets, Math.floor(score / cfg.perTicket));

/** 日付と名前から、毎日同じ並びを作る（ふたりは、同じ並びで遊ぶ） */
export function rngFor(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let s = (h ^ 0x9e3779b9) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- ほしキャッチ ----
export const CATCH = { ROUNDS: 25, STEP_MS: 1200, SHOW_MS: 800, CELLS: 12, MIN_REACT_MS: 120, DECOY_PENALTY: 20 } as const;
export type CatchRound = { t: number; d: number | null };
export function catchPlan(day: string): CatchRound[] {
  const rnd = rngFor(`${day}:catch`);
  const out: CatchRound[] = [];
  for (let i = 0; i < CATCH.ROUNDS; i++) {
    let t = Math.floor(rnd() * CATCH.CELLS);
    if (i > 0 && t === out[i - 1].t) t = (t + 1 + Math.floor(rnd() * (CATCH.CELLS - 1))) % CATCH.CELLS;
    let d: number | null = null;
    if (i >= 4 && rnd() < 0.55) { d = Math.floor(rnd() * CATCH.CELLS); if (d === t) d = (d + 1) % CATCH.CELLS; }   // 💣：さわると減点
    out.push({ t, d });
  }
  return out;
}
export type Hit = { i: number; cell: number; ms: number };
export const hitPoints = (ms: number) => 10 + Math.round(10 * (1 - ms / CATCH.SHOW_MS));
export function scoreCatch(day: string, hits: Hit[]): number {
  const plan = catchPlan(day);
  const seen = new Set<number>();
  let score = 0;
  for (const h of hits) {
    if (!Number.isInteger(h.i) || h.i < 0 || h.i >= CATCH.ROUNDS || seen.has(h.i) || !Number.isFinite(h.ms) || h.ms < 0 || h.ms > CATCH.SHOW_MS) continue;
    const r = plan[h.i];
    if (h.cell === r.t && h.ms >= CATCH.MIN_REACT_MS) { seen.add(h.i); score += hitPoints(h.ms); }
    else if (r.d !== null && h.cell === r.d) { seen.add(h.i); score -= CATCH.DECOY_PENALTY; }
  }
  return Math.max(0, score);
}

// ---- おぼえてタップ ----
export const MEMORY = { CELLS: 9, MAX_LEVEL: 10, SHOW_MS: 520, GAP_MS: 220 } as const;
export function memorySeq(day: string): number[] {
  const rnd = rngFor(`${day}:memory`);
  const out: number[] = [];
  for (let i = 0; i < MEMORY.MAX_LEVEL; i++) { let c = Math.floor(rnd() * MEMORY.CELLS); if (i > 0 && c === out[i - 1]) c = (c + 1 + Math.floor(rnd() * (MEMORY.CELLS - 1))) % MEMORY.CELLS; out.push(c); }
  return out;
}
export function scoreMemory(day: string, taps: number[]): number {
  const seq = memorySeq(day);
  let level = 1, idx = 0, score = 0;
  for (const c of taps) {
    if (level > MEMORY.MAX_LEVEL) break;
    if (c !== seq[idx]) break;                 // まちがえたら、そこで終わり
    idx++;
    if (idx === level) { score += level * 10; level++; idx = 0; }
  }
  return score;
}

// ---- ぴったりストップ ----
export const TIMING = { ROUNDS: 10, MIN_MS: 200, MAX_MS: 8000 } as const;
export type TimingRound = { period: number; center: number; half: number };
export function timingPlan(day: string): TimingRound[] {
  const rnd = rngFor(`${day}:timing`);
  return Array.from({ length: TIMING.ROUNDS }, (_, i) => ({ period: Math.round(2000 - i * 110), center: Math.round(22 + rnd() * 56), half: Math.round((14 - i * 0.85) * 10) / 10 }));
}
/** バーの位置（0〜100）。period ミリ秒で、行って戻る */
export const barPos = (ms: number, period: number) => { const ph = (ms % period) / period; return (ph < 0.5 ? ph * 2 : (1 - ph) * 2) * 100; };
export type Stop = { i: number; ms: number };
export function scoreTiming(day: string, stops: Stop[]): number {
  const plan = timingPlan(day);
  const seen = new Set<number>();
  let score = 0;
  for (const s of stops) {
    if (!Number.isInteger(s.i) || s.i < 0 || s.i >= TIMING.ROUNDS || seen.has(s.i) || !Number.isFinite(s.ms) || s.ms < TIMING.MIN_MS || s.ms > TIMING.MAX_MS) continue;
    seen.add(s.i);
    const r = plan[s.i], dist = Math.abs(barPos(s.ms, r.period) - r.center);
    if (dist <= r.half) score += 10 + Math.round(15 * (1 - dist / r.half));
  }
  return score;
}

export type Payload = { hits?: Hit[]; taps?: number[]; stops?: Stop[] };
export function scoreOf(game: GameKey, day: string, p: Payload): number {
  return game === "catch" ? scoreCatch(day, p.hits ?? []) : game === "memory" ? scoreMemory(day, p.taps ?? []) : scoreTiming(day, p.stops ?? []);
}
/** これより短い時間で「終わった」と言ってきたら、ありえない */
export function minElapsedMs(game: GameKey, p: Payload): number {
  return game === "catch" ? CATCH.ROUNDS * CATCH.STEP_MS - 2500 : game === "memory" ? (p.taps?.length ?? 0) * 180 : (p.stops?.length ?? 0) * 1200;
}
