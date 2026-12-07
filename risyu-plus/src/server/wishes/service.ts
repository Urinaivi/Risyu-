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
  return getWish(user, rows[0].id);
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
  return getWish(user, id);
}

export async function deleteWish(user: AuthUser, id: string): Promise<void> {
  const current = await getWish(user, id);
  if (current.ownerId !== user.id) throw new ApiError("forbidden", "相手のほしいものは削除できません（閲覧のみです）");
  await query(`delete from public.wish_items where id = $1 and owner_id = $2`, [id, user.id]);
}
