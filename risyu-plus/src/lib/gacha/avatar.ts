// アバターの装備ルール（純関数）。サーバー（保存時の検証）と画面（着せ替え）で同じものを使う。
import type { Category } from "./engine";

export const MAX_ACC = 6;
export const MAX_OUTFIT_NAME = 20;
/** 装備は「着けた順」に並べた一覧。あとから着けたものが、同じグループの中で手前になる */
export type Equipment = { items: string[] };
export const STARTER_THEME = "starter";
export const DEFAULT_EQUIPMENT: Equipment = { items: ["starter-back", "starter-eyes", "starter-mouth", "starter-front"] };
export const CATEGORY_LABEL: Record<Category, string> = {
  back_hair: "後ろ髪", front_hair: "前髪", eyes: "目", brow: "眉", mouth: "口", cheek: "ほっぺ", top: "トップス", bottom: "ボトムス",
  onepiece: "ワンピース", shoes: "靴", acc: "アクセサリー", aura: "オーラ",
};
/** 着せ替え画面のタブの順 */
export const DRESS_TABS: Category[] = ["front_hair", "back_hair", "eyes", "brow", "mouth", "cheek", "top", "bottom", "onepiece", "shoes", "acc", "aura"];

// キャンバス（ベースボディと同じ大きさ。パーツの座標は、この中のドット単位）
export const CANVAS_W = 143;
export const CANVAS_H = 146;
export const BODY_IMAGE = "/gacha/base_body.png";

export type Placement = { x: number; y: number; w: number; h: number; rot: number };
export type PartLite = { id: string; category: Category; imagePath: string | null; placement?: Placement | null; name?: string; solo?: boolean };
export type Layer = { src: string; x: number; y: number; w: number; h: number; rot: number; fit: boolean; cat?: Category };

/** 前後の重なり（小さいほど奥）と、同じグループ内を「着けた順」で決めるかどうか */
export const BAND: Record<Category, { band: number; byEquipOrder: boolean }> = {
  aura: { band: 0, byEquipOrder: true },        // 後ろ髪より後ろ（変更不可）
  back_hair: { band: 10, byEquipOrder: false },  // 身体より後ろ
  // 20 = ベースボディ（肌・腕・脚）
  top: { band: 30, byEquipOrder: true },         // 服どうしは、着けた順（新しいほど手前）
  bottom: { band: 30, byEquipOrder: true },
  onepiece: { band: 30, byEquipOrder: true },
  shoes: { band: 25, byEquipOrder: false },      // 足に重ねる（トップス・ボトムス・ワンピースより下）
  cheek: { band: 50, byEquipOrder: false },      // 顔の基準位置
  eyes: { band: 51, byEquipOrder: false },
  brow: { band: 52, byEquipOrder: false },
  mouth: { band: 53, byEquipOrder: false },
  front_hair: { band: 60, byEquipOrder: false },
  acc: { band: 70, byEquipOrder: true },         // 一番手前
};
export const BODY_BAND = 20;
/** 同じカテゴリに、複数着けられるもの */
export const isMulti = (c: Category): boolean => c === "acc" || c === "aura";

export function normalizeEquipment(value: unknown): Equipment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { items: [] };
  const raw = value as { items?: unknown; slots?: unknown; acc?: unknown };
  if (Array.isArray(raw.items)) return { items: [...new Set(raw.items.filter((id): id is string => typeof id === "string"))] };
  // 以前の形（slots + acc）で保存されていたもの
  const slots = raw.slots && typeof raw.slots === "object" && !Array.isArray(raw.slots) ? Object.values(raw.slots).filter((id): id is string => typeof id === "string") : [];
  const acc = Array.isArray(raw.acc) ? raw.acc.filter((id): id is string => typeof id === "string") : [];
  return { items: [...new Set([...slots, ...acc])] };
}

export const equippedIds = (eq: Equipment): string[] => eq.items;
export const isEquipped = (eq: Equipment, id: string) => eq.items.includes(id);

/** 着る／外す（一覧から選ぶ→即時に反映／もう一度選ぶと外す）。
 *  ・同じカテゴリで、アクセサリー・オーラ以外は、新しく着けたもので入れ替わる。着けると、そのグループで一番手前になる
 *  ・ワンピースを着るとトップス・ボトムスは外れ、外しても戻らない。トップス・ボトムスを着るとワンピースが外れる */
export function toggleItem(eq: Equipment, part: PartLite, get: (id: string) => PartLite | undefined): { eq: Equipment; error?: string } {
  if (eq.items.includes(part.id)) return { eq: { items: eq.items.filter((x) => x !== part.id) } };
  const cat = part.category;
  let items = eq.items.filter((id) => {
    const p = get(id);
    if (!p) return true;
    if (!isMulti(cat) && p.category === cat) return false;
    if (cat === "aura" && p.category === "aura" && (part.solo || p.solo)) return false;   // 「単独」のオーラは、ほかのオーラと一緒に着られない
    if (cat === "onepiece" && (p.category === "top" || p.category === "bottom")) return false;
    if ((cat === "top" || cat === "bottom") && p.category === "onepiece") return false;
    return true;
  });
  if (cat === "acc" && items.filter((id) => get(id)?.category === "acc").length >= MAX_ACC) return { eq, error: `アクセサリーは最大${MAX_ACC}個までです` };
  items = [...items, part.id];
  return { eq: { items } };
}

/** 保存してよい装備か（持っていない・存在しない・同じカテゴリの重複・アクセサリー7個以上・ワンピースとの同時着用を拒否）。OKなら null、だめなら理由 */
export function validateEquipment(eq: Equipment, get: (id: string) => PartLite | undefined, owned: (id: string) => boolean): string | null {
  const ids = eq.items;
  if (new Set(ids).size !== ids.length) return "同じパーツが重複しています";
  const cats = new Map<Category, number>();
  for (const id of ids) {
    const p = get(id);
    if (!p) return "着られないパーツが含まれています";
    cats.set(p.category, (cats.get(p.category) ?? 0) + 1);
  }
  for (const [c, n] of cats) if (!isMulti(c) && n > 1) return "同じ種類のパーツは1つしか着られません";
  if ((cats.get("aura") ?? 0) > 1 && ids.some((id) => get(id)?.category === "aura" && get(id)?.solo)) return "単独のオーラは、ほかのオーラと一緒に着られません";
  if ((cats.get("acc") ?? 0) > MAX_ACC) return `アクセサリーは最大${MAX_ACC}個までです`;
  if (ids.some((id) => !owned(id))) return "持っていないパーツは保存できません";
  if (cats.has("onepiece") && (cats.has("top") || cats.has("bottom"))) return "ワンピースとトップス・ボトムスは同時に着られません";
  return null;
}

/** 下から上へ重ねる画像の並び（座標つき）。位置・大きさ・角度は、管理者が決めたものをそのまま使う */
export function layerList(eq: Equipment, get: (id: string) => PartLite | undefined): Layer[] {
  const full = { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, rot: 0 };
  const entries: { band: number; tie: number; layer: Layer }[] = [{ band: BODY_BAND, tie: -1, layer: { src: BODY_IMAGE, ...full, fit: false } }];
  eq.items.forEach((id, i) => {
    const p = get(id);
    if (!p?.imagePath) return;
    const b = BAND[p.category];
    entries.push({ band: b.band, tie: b.byEquipOrder ? i : 0, layer: { src: p.imagePath, ...(p.placement ?? full), fit: !p.placement, cat: p.category } });
  });
  return entries.sort((a, b) => a.band - b.band || a.tie - b.tie).map((e) => e.layer);
}

// ---------- 表情セット ----------
export const EXPRESSIONS = [
  { key: "nico", label: "にこっ" }, { key: "fun", label: "楽しい" }, { key: "sad", label: "かなしい" }, { key: "angry", label: "おこる" }, { key: "sulk", label: "すねる" },
] as const;
export type ExprKey = (typeof EXPRESSIONS)[number]["key"];
export const FACE_CATS = ["eyes", "brow", "cheek", "mouth"] as const;
export type FaceCat = (typeof FACE_CATS)[number];
/** 表情で差し替える、目・眉・ほっぺ・口のパーツ（指定しない所は、いま着けているもののまま） */
export type FaceSet = Partial<Record<FaceCat, string | null>>;

/** 装備に、表情セットを重ねる。指定のあるカテゴリだけ置き換える */
export function applyFace(eq: Equipment, face: FaceSet, get: (id: string) => PartLite | undefined): Equipment {
  const cats = FACE_CATS.filter((c) => face[c]);
  if (cats.length === 0) return eq;
  const keep = eq.items.filter((id) => { const c = get(id)?.category; return !(c && (cats as readonly string[]).includes(c)); });
  return { items: [...keep, ...cats.map((c) => face[c] as string)] };
}
