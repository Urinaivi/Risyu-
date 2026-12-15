import { z } from "zod";
import { isValidDate } from "../../lib/date";
import { createWish, deleteWish, getWish, listCategories, listWishes, loadImage, saveImage, updateWish, type WishFilter } from "../wishes/service";
import { ApiError } from "../errors";
import { api, json, readJson, requireSession } from "../http";

const trimmed = (max: number, msg: string) =>
  z.string().transform((s) => s.trim()).pipe(z.string().max(max, msg).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s), "使えない文字が含まれています"));

const emptyToNull = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), s.nullable());

function urlOf(schemes: string[], label: string) {
  return emptyToNull(
    z.string().transform((s) => s.trim()).pipe(
      z.string().max(500, `${label}は500文字以内にしてください`).refine((s) => {
        try {
          const u = new URL(s);
          return schemes.includes(u.protocol) && !u.username && !u.password;
        } catch {
          return false;
        }
      }, `${label}は ${schemes.map((x) => x + "//").join(" か ")} で始まるURLを入力してください`),
    ),
  );
}

const SAVED_IMAGE = /^\/api\/wish-images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const date = z.string().refine(isValidDate, "日付が正しくありません");
const wishBody = z.object({
  name: trimmed(50, "商品名は50文字以内にしてください").pipe(z.string().min(1, "商品名を入力してください")),
  imageUrl: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().transform((x) => x.trim()).pipe(z.string().max(500, "画像URLは500文字以内にしてください").refine((x) => {
      if (SAVED_IMAGE.test(x)) return true;
      try { const u = new URL(x); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
    }, "画像が正しくありません")).nullable()).default(null),
  productUrl: urlOf(["https:", "http:"], "商品ページのURL").default(null),
  price: z.number({ error: "価格は数字で入力してください" }).int("価格は整数（円）で入力してください")
    .min(0, "価格は0円以上にしてください").max(1_000_000_000, "価格が大きすぎます").nullable().default(null),
  category: emptyToNull(trimmed(20, "カテゴリは20文字以内にしてください")).default(null),
  memo: trimmed(300, "メモは300文字以内にしてください").default(""),
  rating: z.number({ error: "ほしい度を選んでください" }).int().min(1, "ほしい度は1〜5です").max(5, "ほしい度は1〜5です"),
  plannedOn: emptyToNull(date).default(null),
  purchased: z.boolean().default(false),
  purchasedOn: emptyToNull(date).default(null),
});
type Ctx = { params: Promise<{ id: string }> };

function int(v: string | null, lo: number, hi: number, label: string): number | null {
  if (v === null || v === "") return null;
  if (!/^\d{1,10}$/.test(v) || Number(v) < lo || Number(v) > hi) throw new ApiError("bad_request", `${label}の指定が正しくありません`);
  return Number(v);
}
function oneOf<T extends string>(v: string | null, allowed: readonly T[], def: T, label: string): T {
  if (v === null || v === "") return def;
  if (!(allowed as readonly string[]).includes(v)) throw new ApiError("bad_request", `${label}の指定が正しくありません`);
  return v as T;
}

export const wishListHandler = api(async (req) => {
  const s = await requireSession(req);
  const p = new URL(req.url).searchParams;
  const q = (p.get("q") ?? "").trim();
  if (Array.from(q).length > 50) throw new ApiError("bad_request", "検索語は50文字以内にしてください");
  const category = (p.get("category") ?? "").trim();
  const filter: WishFilter = {
    owner: oneOf(p.get("owner"), ["me", "partner"] as const, "me", "持ち主"),
    q,
    status: oneOf(p.get("status"), ["all", "open", "done"] as const, "open", "購入状態"),
    category: category || null,
    ratingMin: int(p.get("ratingMin"), 1, 5, "ほしい度"),
    priceMin: int(p.get("priceMin"), 0, 1_000_000_000, "価格"),
    priceMax: int(p.get("priceMax"), 0, 1_000_000_000, "価格"),
    sort: oneOf(p.get("sort"), ["rating", "price", "planned", "created", "name"] as const, "rating", "並び替え"),
    dir: oneOf(p.get("dir"), ["asc", "desc"] as const, "desc", "並び順"),
  };
  const [list, categories] = await Promise.all([listWishes(s.user, filter), listCategories()]);
  return json({ ...list, categories, me: { id: s.user.id, nickname: s.user.nickname } });
});

export const wishGetHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req);
  const [wish, categories] = await Promise.all([getWish(s.user, (await ctx.params).id), listCategories()]);
  return json({ wish, categories });
});
export const wishCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  return json({ wish: await createWish(s.user, await readJson(req, wishBody)) }, 201);
});
export const wishUpdateHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, wishBody.extend({ expectedVersion: z.number().int().min(1) }));
  return json({ wish: await updateWish(s.user, (await ctx.params).id, b) });
});
export const wishDeleteHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await deleteWish(s.user, (await ctx.params).id);
  return json({ ok: true });
});

// ---------- 保存画像 ----------
export const wishImageUploadHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ data: z.string({ error: "画像を選んでください" }) }), 400_000);
  return json(await saveImage(s.user, b.data), 201);
});
export const wishImageGetHandler = api<Ctx>(async (req, ctx) => {
  await requireSession(req);
  const buf = await loadImage((await ctx.params).id);
  return new Response(new Uint8Array(buf), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
});
