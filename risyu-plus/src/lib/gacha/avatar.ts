// アバターの装備ルール（純関数）。サーバー（保存時の検証）と画面（着せ替え）で同じものを使う。
import type { Category } from "./engine";

export const MAX_ACC = 6;
export const MAX_OUTFITS = 10;
export type Equipment = { slots: Partial<Record<Category, string>>; acc: string[] };   // acc: 髪飾り＋アクセサリー 合わせて最大6
export const STARTER_THEME = "starter";
export const DEFAULT_EQUIPMENT: Equipment = {
  slots: { eyes: "starter-eyes", mouth: "starter-mouth", front_hair: "starter-front", back_hair: "starter-back" },
  acc: [],
};
export const CATEGORY_LABEL: Record<Category, string> = {
  front_hair: "前髪", back_hair: "後ろ髪", eyes: "目", mouth: "口", cheek: "頬", top: "トップス", bottom: "パンツ",
  onepiece: "ワンピース", shoes: "くつ", hair_acc: "髪飾り", acc: "アクセ",
};
export const BODY_IMAGE = "/gacha/base_body.png";
export const BASE_BODY_LAYER = 20;

export type PartLite = { id: string; category: Category; imagePath: string | null; layerOrder: number; name?: string };
const isAcc = (c: Category) => c === "acc" || c === "hair_acc";

export function normalizeEquipment(value: unknown): Equipment {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { slots: {}, acc: [] };
  const raw = value as { slots?: unknown; acc?: unknown };
  const slots = raw.slots && typeof raw.slots === "object" && !Array.isArray(raw.slots)
    ? (Object.fromEntries(Object.entries(raw.slots).filter(([, id]) => typeof id === "string")) as Equipment["slots"])
    : {};
  const acc = Array.isArray(raw.acc) ? raw.acc.filter((id): id is string => typeof id === "string") : [];
  return { slots, acc };
}

export const equippedIds = (eq: Equipment): string[] => [...(Object.values(eq.slots).filter(Boolean) as string[]), ...eq.acc];
export const isEquipped = (eq: Equipment, id: string) => equippedIds(eq).includes(id);

/** 着る／外す。ワンピースを着るとトップス・パンツは外れ、トップス・パンツを着るとワンピースが外れる */
export function toggleItem(eq: Equipment, part: PartLite): { eq: Equipment; error?: string } {
  if (isAcc(part.category)) {
    if (eq.acc.includes(part.id)) return { eq: { ...eq, acc: eq.acc.filter((x) => x !== part.id) } };
    if (eq.acc.length >= MAX_ACC) return { eq, error: `アクセサリーは最大${MAX_ACC}個までです` };
    return { eq: { ...eq, acc: [...eq.acc, part.id] } };
  }
  const slots = { ...eq.slots };
  if (slots[part.category] === part.id) delete slots[part.category];
  else {
    slots[part.category] = part.id;
    if (part.category === "onepiece") { delete slots.top; delete slots.bottom; }
    if (part.category === "top" || part.category === "bottom") delete slots.onepiece;
  }
  return { eq: { ...eq, slots } };
}

/** 保存してよい装備か（持っていないパーツ・カテゴリ違い・重複・多すぎ・ワンピースとの同時着用を拒否）。OKなら null、だめなら理由 */
export function validateEquipment(eq: Equipment, get: (id: string) => PartLite | undefined, owned: (id: string) => boolean): string | null {
  const ids = equippedIds(eq);
  if (new Set(ids).size !== ids.length) return "同じパーツが重複しています";
  if (eq.acc.length > MAX_ACC) return `アクセサリーは最大${MAX_ACC}個までです`;
  for (const [cat, id] of Object.entries(eq.slots)) {
    const p = get(id as string);
    if (!p || p.category !== cat || isAcc(p.category)) return "着られないパーツが含まれています";
  }
  for (const id of eq.acc) { const p = get(id); if (!p || !isAcc(p.category)) return "着られないパーツが含まれています"; }
  if (ids.some((id) => !owned(id))) return "持っていないパーツは保存できません";
  if (eq.slots.onepiece && (eq.slots.top || eq.slots.bottom)) return "ワンピースとトップス・パンツは同時に着られません";
  return null;
}

/** 下から上へ重ねる画像の並び。ワンピース着用中はトップス・パンツを隠す。ボディは後ろ髪の直上。 */
export function layerList(eq: Equipment, get: (id: string) => PartLite | undefined): string[] {
  const hide = !!eq.slots.onepiece;
  const entries: { order: number; tie: number; url: string }[] = [{ order: BASE_BODY_LAYER, tie: -1, url: BODY_IMAGE }];
  equippedIds(eq).forEach((id, tie) => {
    const p = get(id);
    if (!p?.imagePath) return;
    if (hide && (p.category === "top" || p.category === "bottom")) return;
    entries.push({ order: p.layerOrder, tie, url: p.imagePath });
  });
  return entries.sort((a, b) => a.order - b.order || a.tie - b.tie).map((e) => e.url);
}
