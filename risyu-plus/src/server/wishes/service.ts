import { query } from "../db";
import { ApiError } from "../errors";
import type { AuthUser } from "../auth/session";

const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = `w.id, w.owner_id, u.nickname as owner_name, w.name, w.image_url, w.product_url, w.price, w.category, w.memo,
  w.rating, ${D("w.planned_on")} as planned_on, w.purchased, ${D("w.purchased_on")} as purchased_on, w.version, w.created_at`;

export type Wish = {
  id: string; ownerId: string; ownerName: string; name: string; imageUrl: string | null; productUrl: string | null;
  price: number | null; category: string | null; memo: string; rating: number; plannedOn: string | null;
  purchased: boolean; purchasedOn: string | null; version: number; mine: boolean; createdAt: string;
};
type Row = {
  id: string; owner_id: string; owner_name: string; name: string; image_url: string | null; product_url: string | null;
  price: number | null; category: string | null; memo: string; rating: number; planned_on: string | null;
  purchased: boolean; purchased_on: string | null; version: number; created_at: Date;
};
const toWish = (r: Row, me: string): Wish => ({
  id: r.id, ownerId: r.owner_id, ownerName: r.owner_name, name: r.name, imageUrl: r.image_url, productUrl: r.product_url,
  price: r.price, category: r.category, memo: r.memo, rating: r.rating, plannedOn: r.planned_on,
  purchased: r.purchased, purchasedOn: r.purchased_on, version: r.version, mine: r.owner_id === me,
  createdAt: r.created_at.toISOString(),
});

export type WishInput = {
  name: string; imageUrl: string | null; productUrl: string | null; price: number | null; category: string | null;
  memo: string; rating: number; plannedOn: string | null; purchased: boolean; purchasedOn: string | null;
};

export type WishFilter = {
  owner: "me" | "partner"; q: string; status: "all" | "open" | "done"; category: string | null;
  ratingMin: number | null; priceMin: number | null; priceMax: number | null;
  sort: "rating" | "price" | "planned" | "created" | "name"; dir: "asc" | "desc";
};

// 並び替えは固定の対応表だけを使い、入力をそのままSQLに入れない
const SORTS: Record<WishFilter["sort"], string> = {
  rating: "w.rating", price: "w.price", planned: "w.planned_on", created: "w.created_at", name: "w.name",
};

function assertId(id: string): void {
  if (!UUID.test(id)) throw new ApiError("not_found", "見つかりませんでした");
}
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);

export async function listWishes(user: AuthUser, f: WishFilter) {
  const params: unknown[] = [user.id];
  const where: string[] = [f.owner === "me" ? "w.owner_id = $1" : "w.owner_id <> $1"];
  const add = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (f.q) { const p = add(`%${escapeLike(f.q)}%`); where.push(`(w.name ilike ${p} or w.memo ilike ${p})`); }
  if (f.status === "open") where.push("not w.purchased");
  if (f.status === "done") where.push("w.purchased");
  if (f.category) where.push(`w.category = ${add(f.category)}`);
  if (f.ratingMin) where.push(`w.rating >= ${add(f.ratingMin)}`);
  if (f.priceMin !== null) where.push(`w.price >= ${add(f.priceMin)}`);
  if (f.priceMax !== null) where.push(`w.price <= ${add(f.priceMax)}`);
  const col = SORTS[f.sort];
  const dir = f.dir === "asc" ? "asc" : "desc";
  const rows = await query<Row>(
    `select ${COLS} from public.wish_items w join public.users u on u.id = w.owner_id
      where ${where.join(" and ")}
      order by ${col} ${dir} nulls last, w.created_at desc, w.id
      limit 500`,
    params,
  );
  return { wishes: rows.map((r) => toWish(r, user.id)), truncated: rows.length === 500 };
}

/** 登録済みカテゴリ（2人分）。入力の候補に使う */
export async function listCategories(): Promise<string[]> {
  const rows = await query<{ category: string }>(
    `select category from public.wish_items where category is not null group by category order by count(*) desc, category limit 50`,
  );
  return rows.map((r) => r.category);
}

export async function getWish(user: AuthUser, id: string): Promise<Wish> {
  assertId(id);
  const rows = await query<Row>(
    `select ${COLS} from public.wish_items w join public.users u on u.id = w.owner_id where w.id = $1`,
    [id],
  );
  if (!rows[0]) throw new ApiError("not_found", "そのほしいものは見つかりません（削除された可能性があります）");
  return toWish(rows[0], user.id);
}

function checkInput(i: WishInput): void {
  if (!i.purchased && i.purchasedOn) throw new ApiError("bad_request", "未購入のときは購入日を入れられません");
}

export async function createWish(user: AuthUser, i: WishInput): Promise<Wish> {
  checkInput(i);
  const rows = await query<{ id: string }>(
    `insert into public.wish_items (owner_id, name, image_url, product_url, price, category, memo, rating, planned_on, purchased, purchased_on)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [user.id, i.name, i.imageUrl, i.productUrl, i.price, i.category, i.memo, i.rating, i.plannedOn, i.purchased, i.purchasedOn],
  );
  await cleanupImages(user.id);
  return getWish(user, rows[0].id);
}

/** どのほしいものにも使われていない、1日以上前の保存画像を消す */
async function cleanupImages(ownerId: string): Promise<void> {
  await query(
    `delete from public.wish_images i where i.owner_id = $1 and i.created_at < now() - interval '1 day'
        and not exists (select 1 from public.wish_items w where w.image_url = '/api/wish-images/' || i.id::text)`,
    [ownerId],
  );
}

export async function updateWish(user: AuthUser, id: string, i: WishInput & { expectedVersion: number }): Promise<Wish> {
  const current = await getWish(user, id);
  if (current.ownerId !== user.id) throw new ApiError("forbidden", "相手のほしいものは編集できません（閲覧のみです）");
  checkInput(i);
  const rows = await query<{ id: string }>(
    `update public.wish_items set name=$3, image_url=$4, product_url=$5, price=$6, category=$7, memo=$8, rating=$9,
            planned_on=$10, purchased=$11, purchased_on=$12
      where id = $1 and owner_id = $2 and version = $13 returning id`,
    [id, user.id, i.name, i.imageUrl, i.productUrl, i.price, i.category, i.memo, i.rating, i.plannedOn, i.purchased, i.purchasedOn, i.expectedVersion],
  );
  if (!rows[0]) throw new ApiError("conflict", "ほかの操作で変更されました。画面を読み込み直してください");
  await cleanupImages(user.id);
  return getWish(user, id);
}

export async function deleteWish(user: AuthUser, id: string): Promise<void> {
  const current = await getWish(user, id);
  if (current.ownerId !== user.id) throw new ApiError("forbidden", "相手のほしいものは削除できません（閲覧のみです）");
  await query(`delete from public.wish_items where id = $1 and owner_id = $2`, [id, user.id]);
  await cleanupImages(user.id);
}

// ---------- 保存画像 ----------
const SAVED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IMAGES = 600;

/** 端末で小さくしたJPEG（base64）を保存して、表示用のURLを返す */
export async function saveImage(user: AuthUser, base64: string): Promise<{ url: string }> {
  const b64 = base64.replace(/^data:image\/jpeg;base64,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new ApiError("bad_request", "画像の形式が正しくありません");
  const buf = Buffer.from(b64, "base64");
  // JPEGの先頭（FF D8 FF）を確認する。ほかの形式は受け付けない
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw new ApiError("bad_request", "JPEG画像だけ保存できます");
  if (buf.length > 280_000) throw new ApiError("bad_request", "画像が大きすぎます");
  await cleanupImages(user.id);
  const n = await query<{ n: number }>(`select count(*)::int as n from public.wish_images where owner_id = $1`, [user.id]);
  if (n[0].n >= MAX_IMAGES) throw new ApiError("conflict", "保存できる画像の数が上限です。使っていない画像は自動で消えます。しばらくしてからお試しください");
  const r = await query<{ id: string }>(`insert into public.wish_images (owner_id, mime, data) values ($1,'image/jpeg',$2) returning id`, [user.id, b64]);
  return { url: `/api/wish-images/${r[0].id}` };
}

export async function loadImage(id: string): Promise<Buffer> {
  if (!SAVED.test(id)) throw new ApiError("not_found", "画像が見つかりません");
  const r = await query<{ data: string }>(`select data from public.wish_images where id = $1`, [id]);
  if (!r[0]) throw new ApiError("not_found", "画像が見つかりません");
  return Buffer.from(r[0].data, "base64");
}
