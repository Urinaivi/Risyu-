import type { Category, Rarity } from "../../lib/gacha/engine";

// 最初に1回だけ入れる初期データ（仮のイラスト）。本物の素材は、管理画面（あとのバッチ）で差し替える。
export const SEED_THEMES = [
  { id: "strawberry", name: "いちごスイーツ", description: "ふわふわ甘いいちごのコーデ", kind: "event", starts: "2026-11-20T00:00:00+09:00", ends: "2026-12-31T23:59:59+09:00", sort: 0 },
  { id: "winter", name: "冬のふわふわ", description: "あったかもこもこ冬支度", kind: "event", starts: "2026-12-01T00:00:00+09:00", ends: "2027-01-31T23:59:59+09:00", sort: 1 },
  { id: "fantasy", name: "ファンタジー", description: "魔法とお姫様の物語", kind: "permanent", starts: "2026-01-01T00:00:00+09:00", ends: null, sort: 2 },
  { id: "classical", name: "クラシカル", description: "上品でレトロなお出かけ服", kind: "permanent", starts: "2026-01-01T00:00:00+09:00", ends: null, sort: 3 },
] as const;

// 各テーマに同じ20点（Gacha Lab の初期データと同じ並び）
export const SEED_PART_TEMPLATE: { name: string; category: Category; rarity: Rarity }[] = [
  { name: "ぱっつん前髪", category: "front_hair", rarity: "N" },
  { name: "ロングヘア", category: "back_hair", rarity: "N" },
  { name: "きらきらの目", category: "eyes", rarity: "R" },
  { name: "ほんのりチーク", category: "cheek", rarity: "N" },
  { name: "ふんわりブラウス", category: "top", rarity: "R" },
  { name: "プリーツスカート", category: "bottom", rarity: "R" },
  { name: "リボンシューズ", category: "shoes", rarity: "N" },
  { name: "リボンカチューシャ", category: "hair_acc", rarity: "R" },
  { name: "ハートのネックレス", category: "acc", rarity: "SR" },
  { name: "ドレス", category: "onepiece", rarity: "SR" },
  { name: "ティアラ", category: "hair_acc", rarity: "SSR" },
  { name: "ロイヤルドレス", category: "onepiece", rarity: "SSR" },
  { name: "星のステッキ", category: "acc", rarity: "SSR" },
  { name: "にっこりお口", category: "mouth", rarity: "N" },
  { name: "もこもこニット", category: "top", rarity: "N" },
  { name: "ミニスカート", category: "bottom", rarity: "N" },
  { name: "ブーツ", category: "shoes", rarity: "R" },
  { name: "ミニバッグ", category: "acc", rarity: "R" },
  { name: "ツインテール", category: "back_hair", rarity: "SR" },
  { name: "天使の羽", category: "acc", rarity: "SECRET" },
];

// 重なりの順番（小さいほど奥）。アバター表示（あとのバッチ）で使う
export const LAYER_ORDER: Record<Category, number> = {
  back_hair: 10, cheek: 30, mouth: 40, eyes: 50, front_hair: 60, shoes: 65, onepiece: 70, top: 80, bottom: 90, hair_acc: 105, acc: 110,
};
