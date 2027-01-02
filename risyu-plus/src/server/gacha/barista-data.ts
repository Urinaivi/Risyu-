import { randomBytes } from "node:crypto";
import { CATEGORIES, CUSTOM_CATEGORIES, EMPTY_OVERRIDES, PROTECTED_ITEMS, applyCatalog, itemKey, type Catalog, type CatalogOverrides, type Category, type Item } from "../../lib/gacha/barista";
import { query, type Tx } from "../db";
import { ApiError } from "../errors";
import { CUSTOMERS, type Customer } from "./barista-content";

// バリスタEveryday：お客さんと材料の「編集・追加・かくす」。もとのデータ（コード）に、管理画面での変更を重ねる。
type Q = Pick<Tx, "query">;
const KEY_C = "barista_customers", KEY_I = "barista_catalog";
type CustomerOv = { edits: Record<string, Customer>; added: Customer[]; hidden: string[] };
const EMPTY_C: CustomerOv = { edits: {}, added: [], hidden: [] };

async function load<T>(q: Q, key: string, empty: T): Promise<T> {
  const r = await q.query<{ value: string }>(`select value from public.points_meta where key = $1`, [key]);
  try { return r[0] ? ({ ...empty, ...JSON.parse(r[0].value) } as T) : empty; } catch { return empty; }
}
const save = (key: string, v: unknown) => query(`insert into public.points_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(v)]);

// ---- お客さん ----
export type AdminCustomer = Customer & { enabled: boolean; custom: boolean; edited: boolean };
export async function allCustomers(q: Q = { query }): Promise<AdminCustomer[]> {
  const ov = await load<CustomerOv>(q, KEY_C, EMPTY_C);
  const list: AdminCustomer[] = CUSTOMERS.map((c) => ({ ...(ov.edits[c.id] ?? c), enabled: !ov.hidden.includes(c.id), custom: false, edited: !!ov.edits[c.id] }));
  for (const c of ov.added) list.push({ ...c, enabled: !ov.hidden.includes(c.id), custom: true, edited: false });
  return list;
}
/** 来店するお客さん（かくしていない人だけ） */
export async function activeCustomers(q: Q = { query }): Promise<Customer[]> {
  const rows = await allCustomers(q);
  const on = rows.filter((c) => c.enabled);
  return (on.length ? on : rows).map((r) => { const { enabled, custom, edited, ...c } = r; void enabled; void custom; void edited; return c; });
}
/** 来店したお客さん（かくしていても、いまの接客・過去の記録は引ける） */
export async function customerById(id: string, q: Q = { query }): Promise<Customer | undefined> {
  const r = (await allCustomers(q)).find((c) => c.id === id);
  if (!r) return undefined;
  const { enabled, custom, edited, ...c } = r; void enabled; void custom; void edited;
  return c;
}
export async function saveCustomer(c: Customer, enabled: boolean): Promise<void> {
  const ov = await load<CustomerOv>({ query }, KEY_C, EMPTY_C);
  const isDefault = CUSTOMERS.some((x) => x.id === c.id);
  if (isDefault) ov.edits[c.id] = c;
  else {
    const i = ov.added.findIndex((x) => x.id === c.id);
    if (i >= 0) ov.added[i] = c; else { if (ov.added.length >= 60) throw new ApiError("bad_request", "お客さんを増やせるのは、60人までです"); ov.added.push(c); }
  }
  ov.hidden = ov.hidden.filter((x) => x !== c.id);
  if (!enabled) ov.hidden.push(c.id);
  if ((await allCustomersWith(ov)).filter((x) => x.enabled).length < 1) throw new ApiError("bad_request", "お客さんは、最低でも1人は来店できるようにしてください");
  await save(KEY_C, ov);
}
async function allCustomersWith(ov: CustomerOv) {
  return [...CUSTOMERS, ...ov.added].map((c) => ({ id: c.id, enabled: !ov.hidden.includes(c.id) }));
}
/** 追加したお客さんを消す／編集したもとのお客さんを、もとに戻す */
export async function removeCustomer(id: string): Promise<void> {
  const ov = await load<CustomerOv>({ query }, KEY_C, EMPTY_C);
  ov.added = ov.added.filter((x) => x.id !== id); delete ov.edits[id];
  if (!CUSTOMERS.some((x) => x.id === id)) ov.hidden = ov.hidden.filter((x) => x !== id);
  await save(KEY_C, ov);
}
export const newCustomerId = () => `u${randomBytes(4).toString("hex")}`;

// ---- 材料 ----
export type AdminItem = { cat: Category; item: Item; enabled: boolean; custom: boolean; edited: boolean; locked: boolean };
export async function catalogOverrides(q: Q = { query }): Promise<CatalogOverrides> { return load<CatalogOverrides>(q, KEY_I, EMPTY_OVERRIDES); }
/** いま使える材料（かくした材料はのぞく） */
export async function getCatalog(q: Q = { query }): Promise<Catalog> { return applyCatalog(await catalogOverrides(q)); }
export async function allItems(): Promise<AdminItem[]> {
  const ov = await catalogOverrides();
  const base = applyCatalog({ ...EMPTY_OVERRIDES, edits: ov.edits, added: ov.added, hidden: [] });
  const added = new Set(ov.added.map((a) => itemKey(a.cat, a.item.id)));
  return CATEGORIES.flatMap((cat) => base[cat].map((item) => ({
    cat, item, enabled: !ov.hidden.includes(itemKey(cat, item.id)) || PROTECTED_ITEMS.has(itemKey(cat, item.id)), custom: added.has(itemKey(cat, item.id)),
    edited: !!ov.edits[itemKey(cat, item.id)], locked: PROTECTED_ITEMS.has(itemKey(cat, item.id)),
  })));
}
export async function saveItem(cat: Category, item: Item, enabled: boolean): Promise<void> {
  const ov = await catalogOverrides();
  const key = itemKey(cat, item.id);
  const isAdded = ov.added.some((a) => a.cat === cat && a.item.id === item.id);
  const exists = isAdded || applyCatalog(EMPTY_OVERRIDES)[cat].some((x) => x.id === item.id);
  if (!exists) {
    if (!CUSTOM_CATEGORIES.includes(cat)) throw new ApiError("bad_request", "このカテゴリには、材料を追加できません");
    if (ov.added.length >= 80) throw new ApiError("bad_request", "追加できる材料は、80こまでです");
    ov.added.push({ cat, item });
  } else if (isAdded) ov.added = ov.added.map((a) => (a.cat === cat && a.item.id === item.id ? { cat, item } : a));
  else ov.edits[key] = item;
  ov.hidden = ov.hidden.filter((x) => x !== key);
  if (!enabled) { if (PROTECTED_ITEMS.has(key)) throw new ApiError("bad_request", "この材料は、はじめに使うもののため、かくせません"); ov.hidden.push(key); }
  if (cat === "ext" && (item.bases ?? []).length === 0) throw new ApiError("bad_request", "抽出方法は、使えるベースをひとつ以上えらんでください");
  await save(KEY_I, ov);
}
export async function removeItem(cat: Category, id: string): Promise<void> {
  const ov = await catalogOverrides(), key = itemKey(cat, id);
  ov.added = ov.added.filter((a) => !(a.cat === cat && a.item.id === id)); delete ov.edits[key];
  if (!applyCatalog(EMPTY_OVERRIDES)[cat].some((x) => x.id === id)) ov.hidden = ov.hidden.filter((x) => x !== key);
  await save(KEY_I, ov);
}
export const newItemId = () => `u${randomBytes(4).toString("hex")}`;
