// バリスタEveryday：ブラウザとサーバーで共通のきまり（材料・味の計算・ランク・ラテアートの採点）
// お客さんの好み（ひみつ）はここには置かない → src/server/gacha/barista-content.ts

export const TASTE_KEYS = ["sweet", "bitter", "acid", "body", "aroma", "milk", "temp"] as const;
export type TasteKey = (typeof TASTE_KEYS)[number];
export type Taste = Record<TasteKey, number>;
export const TASTE_LABEL: Record<TasteKey, string> = { sweet: "甘さ", bitter: "苦味", acid: "酸味", body: "コク", aroma: "香り", milk: "ミルク感", temp: "温度" };

export type Item = { id: string; name: string; emoji: string; rank: number; d: Partial<Taste>; note: string; bases?: string[] };   // bases：抽出方法だけ。どのベースで使えるか
export type Category = "base" | "bean" | "grind" | "ext" | "milk" | "syrup" | "topping" | "art";
const it = (id: string, name: string, emoji: string, rank: number, note: string, d: Partial<Taste> = {}, bases?: string[]): Item => (bases ? { id, name, emoji, rank, d, note, bases } : { id, name, emoji, rank, d, note });
export type Catalog = Record<Category, Item[]>;

export const CATALOG: Catalog = {
  base: [
    it("espresso", "エスプレッソ（ホット）", "☕", 1, "ぎゅっと濃い、あたたかいベース", { bitter: 35, body: 35, aroma: 25, acid: 10 }),
    it("drip", "ドリップ（ホット）", "🫖", 1, "すっきり、あたたかいベース", { bitter: 22, body: 18, aroma: 30, acid: 18 }),
    it("cold", "アイス", "🧊", 3, "冷たいベース。すっきり軽い", { bitter: 15, body: 15, aroma: 18, acid: 12 }),
  ],
  bean: [
    it("brazil", "ブラジル・サントス", "🫘", 1, "ナッツのようなやさしいコク", { body: 10, bitter: 8, sweet: 4, aroma: 5 }),
    it("colombia", "コロンビア", "🫘", 1, "まるい甘みと、ほどよい酸味", { body: 6, sweet: 6, acid: 6, aroma: 8 }),
    it("mandheling", "マンデリン", "🫘", 1, "どっしり重い、深いコク", { body: 14, bitter: 10, aroma: 4 }),
    it("ethiopia", "エチオピア・イルガチェフェ", "🫘", 2, "花のような香りと、明るい酸味", { acid: 16, aroma: 14, sweet: 4 }),
    it("guatemala", "グアテマラ", "🫘", 3, "チョコのような甘さと、しっかりした香り", { body: 8, acid: 8, sweet: 5, aroma: 8 }),
    it("kenya", "ケニア", "🫘", 5, "ベリーのような、はっきりした酸味", { acid: 18, body: 6, aroma: 10 }),
    it("bluemountain", "ジャマイカ・ブルーマウンテン", "🫘", 8, "バランスの王様。やわらかく上品", { sweet: 8, aroma: 12, body: 8, acid: 6, bitter: -2 }),
    it("geisha", "パナマ・ゲイシャ", "🫘", 10, "うっとりする、華やかな香り", { aroma: 22, acid: 10, sweet: 8 }),
  ],
  grind: [
    it("coarse", "粗挽き", "⚙️", 1, "すっきり軽め", { bitter: -6, acid: 4, body: -4 }),
    it("medium", "中挽き", "⚙️", 1, "いちばん基本"),
    it("fine", "細挽き", "⚙️", 1, "濃く、しっかり", { bitter: 6, body: 4, acid: -4 }),
    it("xfine", "極細挽き", "⚙️", 4, "とても濃い。苦味が強く出る", { bitter: 12, body: 8, acid: -6 }),
  ],
  ext: [
    it("machine", "エスプレッソマシン", "🔧", 1, "圧力でぎゅっと抽出", { body: 8, bitter: 4, aroma: 2 }, ["espresso"]),
    it("paper", "ペーパードリップ", "📜", 1, "雑味が少なく、すっきり", { aroma: 4, acid: 2 }, ["drip"]),
    it("press", "フレンチプレス", "🫙", 2, "豆の油分まで味わう", { body: 12, bitter: 2 }, ["drip", "cold"]),
    it("colddrip", "水出し", "💧", 3, "まろやかで、苦味がやさしい", { acid: -4, bitter: -6, sweet: 4, body: 2 }, ["cold"]),
    it("siphon", "サイフォン", "🧪", 6, "香りが華やかに立つ", { aroma: 10, sweet: 3 }, ["drip"]),
    it("aeropress", "エアロプレス", "💉", 7, "クリアで、コクもある", { body: 6, aroma: 5 }, ["espresso"]),
  ],
  milk: [
    it("none", "ミルクなし", "🚫", 1, "ブラックで"),
    it("whole", "牛乳", "🥛", 1, "ベーシックなミルク", { milk: 45, sweet: 5, body: 5, bitter: -10, acid: -5 }),
    it("lowfat", "低脂肪乳", "🥛", 2, "あっさり軽いミルク", { milk: 38, body: 2, bitter: -8 }),
    it("soy", "豆乳", "🌱", 3, "やさしい豆の風味", { milk: 42, body: 4, aroma: 2, acid: -3, sweet: 2 }),
    it("oat", "オーツミルク", "🌾", 4, "ほんのり甘く、まるい", { milk: 44, sweet: 8, body: 8, bitter: -8 }),
    it("almond", "アーモンドミルク", "🌰", 6, "香ばしくて軽い", { milk: 36, aroma: 6, sweet: 3, body: -2 }),
  ],
  syrup: [
    it("none", "シロップなし", "🚫", 1, "そのままで"),
    it("vanilla", "バニラ", "🍦", 1, "やさしい甘い香り", { sweet: 22, aroma: 5 }),
    it("caramel", "キャラメル", "🍮", 1, "ほろ苦く、濃い甘さ", { sweet: 26, body: 4 }),
    it("brownsugar", "ブラウンシュガー", "🟤", 2, "コクのある甘さ", { sweet: 20, body: 5, bitter: -2 }),
    it("hazelnut", "ヘーゼルナッツ", "🌰", 4, "香ばしい甘さ", { sweet: 18, aroma: 10, body: 3 }),
    it("kuromitsu", "黒蜜", "🍯", 5, "和の深い甘さ", { sweet: 22, body: 6, aroma: 3 }),
    it("lavender", "ラベンダー", "💜", 7, "花の香りがふわり", { sweet: 14, aroma: 16 }),
  ],
  topping: [
    it("none", "トッピングなし", "🚫", 1, "そのままで"),
    it("whip", "ホイップクリーム", "🍥", 1, "ふわふわ、まろやか", { sweet: 6, milk: 8, body: 4 }),
    it("cinnamon", "シナモン", "🌿", 2, "あたたかい香りをひとふり", { aroma: 8, sweet: 2, bitter: 2 }),
    it("choco", "チョコソース", "🍫", 3, "甘さとコクをプラス", { sweet: 10, bitter: 4, body: 5 }),
    it("marshmallow", "マシュマロ", "☁️", 5, "とろっと溶ける甘さ", { sweet: 12, milk: 2 }),
    it("saltcream", "ソルトクリーム", "🧂", 8, "塩気とコクがクセになる", { sweet: 6, body: 8, milk: 6 }),
  ],
  art: [
    it("none", "ラテアートなし", "🚫", 1, "シンプルに"),
    it("heart", "ハート", "💗", 1, "いちばん基本のかたち"),
    it("rosetta", "ロゼッタ", "🌿", 3, "葉っぱのような、ゆらゆら模様"),
    it("tulip", "チューリップ", "🌷", 6, "花びらを重ねたかたち"),
    it("swan", "スワン", "🦢", 9, "むずかしい、優雅な白鳥"),
  ],
};
export const CATEGORY_LABEL: Record<Category, string> = { base: "ベース", bean: "コーヒー豆", grind: "挽き方", ext: "抽出方法", milk: "ミルク", syrup: "シロップ", topping: "トッピング", art: "ラテアート" };
export const CATEGORIES = Object.keys(CATALOG) as Category[];
export const findItem = (cat: Category, id: string, catalog: Catalog = CATALOG): Item | undefined => catalog[cat].find((x) => x.id === id);

/** そのベースで使える抽出方法（id） */
export const extFor = (base: string, catalog: Catalog = CATALOG): string[] => catalog.ext.filter((x) => (x.bases ?? []).includes(base)).map((x) => x.id);
/** 温度のスライダーの範囲（ホット／アイス） */
export const TEMP_RANGE = { hot: [50, 100], cold: [0, 45] } as const;
export const isCold = (base: string) => base === "cold";

export const ART_DIFFICULTY: Record<string, number> = { none: 0, heart: 4, rosetta: 8, tulip: 11, swan: 15 };
export const SUGAR_D = [0, 8, 16] as const;

// ---- ドリンク ----
export type Drink = {
  base: string; bean: string; grind: string; ext: string; milk: string; syrup: string; topping: string; art: string;
  sugar: 0 | 1 | 2;
  extractPos: number;   // 抽出ゲージ（0〜100。50が、ちょうどいい）
  milkPos: number;      // ミルクを注ぐ量ゲージ（0〜100。50が、ちょうどいい。ミルクなしのときは無視）
  temp: number;         // 温度（0〜100）
};
export type Ops = { grind: number; art: number; pour?: number };   // ミルを回す出来／ラテアートのなぞり精度／お湯を少しずつ注ぐ出来（緑の中にいた時間の割合）。すべて0〜100

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
export function computeTaste(d: Drink, catalog: Catalog = CATALOG): Taste {
  const t: Taste = { sweet: 0, bitter: 0, acid: 0, body: 0, aroma: 0, milk: 0, temp: 0 };
  const add = (x: Partial<Taste> | undefined, k = 1) => { if (x) for (const key of TASTE_KEYS) t[key] += (x[key] ?? 0) * k; };
  for (const cat of ["base", "bean", "grind", "ext", "syrup", "topping"] as const) add(findItem(cat, d[cat], catalog)?.d);
  add(findItem("milk", d.milk, catalog)?.d, d.milk === "none" ? 0 : 0.5 + clamp(d.milkPos) / 100);
  const e = clamp(d.extractPos) - 50;
  t.bitter += e * 0.3; t.acid -= e * 0.3; t.body += e * 0.15;   // 長く抽出（右）→ 苦く・コクが出る／短く（左）→ 酸っぱく軽い
  t.sweet += SUGAR_D[d.sugar] ?? 0;
  t.temp = d.temp;
  for (const k of TASTE_KEYS) t[k] = Math.round(clamp(t[k]));
  return t;
}
export function validateDrink(d: Drink, rank: number, catalog: Catalog = CATALOG): string | null {
  for (const cat of CATEGORIES) {
    const it = findItem(cat, d[cat], catalog);
    if (!it) return "材料の指定が正しくありません";
    if (it.rank > rank) return `「${it.name}」は、まだ使えません（ランク${it.rank}で解放）`;
  }
  if (!extFor(d.base, catalog).includes(d.ext)) return "このベースでは、その抽出方法は使えません";
  if (d.milk === "none" && d.art !== "none") return "ラテアートには、ミルクが必要です";
  if (![0, 1, 2].includes(d.sugar)) return "砂糖の量が正しくありません";
  for (const v of [d.extractPos, d.milkPos, d.temp]) if (!Number.isFinite(v) || v < 0 || v > 100) return "ゲージの値が正しくありません";
  const [lo, hi] = isCold(d.base) ? TEMP_RANGE.cold : TEMP_RANGE.hot;
  if (d.temp < lo || d.temp > hi) return "温度が、このベースの範囲をこえています";
  return null;
}

/** 「ちょうどいい」ゾーン（50±8）からのずれで、操作の精度（0〜100）を出す */
export const gaugePrecision = (pos: number) => { const dist = Math.abs(pos - 50); return Math.round(dist <= 8 ? 100 : Math.max(0, 100 - (dist - 8) * 2.2)); };
export const SWEET_SPOT = { center: 50, half: 8 } as const;

// ---- ラテアート：なぞる線 ----
export type Pt = [number, number];
/** トッピングのお絵描き（見た目だけ。味や点数には関係しない）。座標は、カップの水面を 0〜1 にした位置 */
export type Paint = { choco: Pt[][]; cin: Pt[]; mallow: Pt[] };
export const EMPTY_PAINT: Paint = { choco: [], cin: [], mallow: [] };
/** 冷たさ（温度）から、氷の数（0〜3）。アイスだけ。冷たいほど、氷が多い */
export const iceCount = (temp: number) => Math.min(3, Math.max(0, Math.round((TEMP_RANGE.cold[1] - temp) / 15)));
export function resample(pts: Pt[], n: number): Pt[] {
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = seg[seg.length - 1] || 1;
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const s = (total * k) / (n - 1);
    let i = 1; while (i < seg.length - 1 && seg[i] < s) i++;
    const f = (s - seg[i - 1]) / ((seg[i] - seg[i - 1]) || 1);
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]);
  }
  return out;
}
/** 0〜1 の座標の、お手本の線 */
export function artPath(kind: string): Pt[] {
  if (kind === "heart") {
    const raw: Pt[] = [];
    for (let k = 0; k <= 60; k++) { const t = Math.PI - (k / 60) * 2 * Math.PI; raw.push([16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); }
    return resample(raw.map(([x, y]) => [0.5 + x / 38, 0.5 + (y + 2) / 36] as Pt), 60);
  }
  if (kind === "rosetta") {
    const raw: Pt[] = [];
    for (let k = 0; k <= 8; k++) { const y = 0.9 - k * 0.1; raw.push([0.5 + (k % 2 === 0 ? -0.2 : 0.2) * (1 - k / 11), y]); }
    raw.push([0.5, 0.08]); raw.push([0.5, 0.92]);
    return resample(raw, 60);
  }
  if (kind === "tulip") return resample([[0.5, 0.9], [0.27, 0.62], [0.24, 0.3], [0.32, 0.14], [0.42, 0.34], [0.5, 0.1], [0.58, 0.34], [0.68, 0.14], [0.76, 0.3], [0.73, 0.62], [0.5, 0.9]], 60);
  if (kind === "swan") return resample([[0.18, 0.72], [0.4, 0.88], [0.7, 0.84], [0.84, 0.62], [0.72, 0.46], [0.58, 0.38], [0.6, 0.2], [0.72, 0.12], [0.84, 0.16]], 60);
  return [];
}
/** なぞった線（0〜1座標）をお手本と比べて、0〜100 点。なぞり残しが少なく、はみ出しも少ないほど高い */
export function artScore(drawn: Pt[], kind: string): number {
  const ref = artPath(kind);
  if (ref.length === 0 || drawn.length < 5) return 0;
  const near = (p: Pt, set: Pt[], r: number) => set.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= r);
  const cover = ref.filter((p) => near(p, drawn, 0.075)).length / ref.length;
  const fit = drawn.filter((p) => near(p, ref, 0.09)).length / drawn.length;
  return Math.round(clamp((0.6 * cover + 0.4 * fit) * 112));
}

// ---- 満足度・評価 ----
export type Grade = "S" | "A" | "B" | "C" | "D";
export const gradeOf = (sat: number): Grade => sat >= 95 ? "S" : sat >= 85 ? "A" : sat >= 70 ? "B" : sat >= 50 ? "C" : "D";
export const GRADES: Grade[] = ["S", "A", "B", "C", "D"];

// ---- ランク ----
export const RANK_NAMES = ["見習いバリスタ", "アルバイト", "ホールスタッフ", "ドリップ係", "エスプレッソ係", "ラテアーティスト", "ベテランバリスタ", "ヘッドバリスタ", "マスターバリスタ", "伝説のバリスタ"] as const;
export const MAX_RANK = 10;
export type BaristaCfg = { maxPlays: number; winBonus: number; expAt: number[]; baseSalary: number[]; bonus: Record<Grade, number> };
/** チケット量・必要経験値は、かり。管理画面で、いつでも変えられる */
export const DEFAULT_BARISTA_CFG: BaristaCfg = {
  maxPlays: 3, winBonus: 20,
  expAt: [0, 70, 180, 350, 600, 950, 1450, 2150, 3150, 4600],
  baseSalary: [2, 2, 3, 3, 4, 4, 5, 5, 6, 7],
  bonus: { S: 5, A: 3, B: 2, C: 1, D: 0 },
};
export const rankOf = (exp: number, expAt: number[]) => { let r = 1; for (let i = 1; i < expAt.length; i++) if (exp >= expAt[i]) r = i + 1; return Math.min(MAX_RANK, r); };
export const salaryOf = (cfg: BaristaCfg, rank: number, g: Grade) => (cfg.baseSalary[Math.min(MAX_RANK, Math.max(1, rank)) - 1] ?? 0) + (cfg.bonus[g] ?? 0);
/** そのランクで、新しく解放される材料 */
export function unlockedAt(rank: number, catalog: Catalog = CATALOG): { cat: Category; item: Item }[] {
  return CATEGORIES.flatMap((cat) => catalog[cat].filter((x) => x.rank === rank).map((item) => ({ cat, item })));
}

// ---- 材料の編集（管理画面）：もとの材料 + 編集・追加・かくす ----
export type CatalogOverrides = { edits: Record<string, Item>; added: { cat: Category; item: Item }[]; hidden: string[] };
export const EMPTY_OVERRIDES: CatalogOverrides = { edits: {}, added: [], hidden: [] };
export const itemKey = (cat: Category, id: string) => `${cat}:${id}`;
/** 最初に使う材料・「なし」は、かくせない（ドリンクが作れなくなるため） */
export const PROTECTED_ITEMS = new Set(["base:espresso", "base:drip", "bean:colombia", "grind:medium", "ext:paper", "milk:none", "syrup:none", "topping:none", "art:none", "art:heart"]);
export const CUSTOM_CATEGORIES: Category[] = ["bean", "grind", "ext", "milk", "syrup", "topping"];
export function applyCatalog(ov: CatalogOverrides = EMPTY_OVERRIDES, base: Catalog = CATALOG): Catalog {
  const out = {} as Catalog;
  for (const cat of CATEGORIES) {
    const list = base[cat].map((x) => ov.edits[itemKey(cat, x.id)] ?? x);
    for (const a of ov.added) if (a.cat === cat) list.push(a.item);
    out[cat] = list.filter((x) => PROTECTED_ITEMS.has(itemKey(cat, x.id)) || !ov.hidden.includes(itemKey(cat, x.id)));
  }
  return out;
}
