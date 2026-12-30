import type { Grade, Taste } from "./barista";
// バリスタEveryday：画面とサーバーで共通の、やりとりの型
export type PublicPlay = { playId: string; customer: { id: string; name: string; emoji: string; sprite: number }; intro: string[]; questions: { id: string; text: string }[]; asked: { id: string; q: string; a: string }[]; rank: number };
export type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
export type BaristaState = {
  today: string; tickets: number; maxPlays: number; used: number; left: number;
  rank: number; rankName: string; exp: number; rankFrom: number; rankTo: number | null;
  best: number | null; high: number | null; partnerHigh: number | null; visits: number;
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number; winBonus: number;
  play: PublicPlay | null; salary: { base: number; bonus: Record<Grade, number> };
};
export type BaristaResult = {
  customer: { name: string; emoji: string; sprite: number }; drinkName: string; eval: { taste: Taste; target: Taste; scores: { match: number; balance: number; operation: number; art: number; completeness: number }; satisfaction: number; grade: Grade; exp: number; good: string[]; improve: string[]; comment: string[]; bye: string };
  tickets: { base: number; bonus: number; total: number }; exp: { gained: number; total: number; rank: number; rankName: string; from: number; to: number | null; prevRank: number };
  unlocked: { cat: string; id: string; name: string; emoji: string }[];
  best: number; prevHigh: number; newHigh: boolean; balance: number; visits: number;
};
