import type { Catalog, Grade, Taste, TasteKey } from "./barista";
// バリスタEveryday：画面とサーバーで共通の、やりとりの型
/** 聞いた答えが「味のどのあたりか」。画面のチェックリストで、いまのドリンクが合っているかを調べる */
export type Hint = { key: TasteKey; lo: number; hi: number; word: string };
export type AskedLine = { id: string; q: string; a: string; hint: Hint | null };
export type PublicPlay = { playId: string; customer: { id: string; name: string; emoji: string; sprite: number }; intro: string[]; questions: { id: string; text: string }[]; asked: AskedLine[]; rank: number };
export type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
export type BaristaState = {
  today: string; tickets: number; maxPlays: number; used: number; left: number;
  rank: number; rankName: string; exp: number; rankFrom: number; rankTo: number | null;
  best: number | null; high: number | null; partnerHigh: number | null; visits: number; gradeCounts: Record<Grade, number>;
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number; winBonus: number;
  play: PublicPlay | null; testPlay: PublicPlay | null; salary: { base: number; bonus: Record<Grade, number> }; catalog: Catalog;
};
/** お客さんの「いままでに分かった好み」 */
export type CustomerNotes = {
  customer: { id: string; name: string; emoji: string; sprite: number; persona: string; tail: string };
  visits: number; bestSatisfaction: number | null; bestGrade: Grade | null;
  habits: { q: string; a: string }[];
  days: { day: string; mood: string; grade: Grade | null; lines: { q: string; a: string }[] }[];
};
export type BaristaResult = {
  test?: boolean;
  customer: { name: string; emoji: string; sprite: number }; drinkName: string; eval: { taste: Taste; target: Taste; scores: { match: number; balance: number; operation: number; art: number; completeness: number }; satisfaction: number; grade: Grade; exp: number; good: string[]; improve: string[]; comment: string[]; bye: string };
  tickets: { base: number; bonus: number; total: number }; exp: { gained: number; total: number; rank: number; rankName: string; from: number; to: number | null; prevRank: number };
  unlocked: { cat: string; id: string; name: string; emoji: string }[];
  best: number; prevHigh: number; newHigh: boolean; balance: number; visits: number;
};
/** お客様図鑑の1人ぶん（まだ会っていない人は met=false で、名前もかくす） */
export type CustomerDexEntry = { id: string; sprite: number; met: boolean; name: string; emoji: string; persona: string; visits: number; best: number | null; bestGrade: Grade | null };
