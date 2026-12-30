/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const item = (o: Record<string, unknown> = {}) => ({ name: "トートバッグ", rating: 4, ...o });
const add = (u: "me" | "partner", o: Record<string, unknown> = {}) => h.call(h[u], "POST", "/api/wishes", item(o));
const list = (u: "me" | "partner", qs = "") => h.call(h[u], "GET", `/api/wishes?${qs.includes("status=") ? "" : "status=all"}${qs}`);

describe("登録と入力の検証", () => {
  it("最小の入力で登録でき、持ち主が自分になる", async () => {
    const r = await add("me");
    expect(r.status).toBe(201);
    expect(r.body.wish).toMatchObject({ name: "トートバッグ", rating: 4, price: null, purchased: false, mine: true, ownerName: "りな", memo: "" });
  });
  it("不正な入力は400", async () => {
    for (const o of [
      { name: "  " }, { name: "あ".repeat(51) }, { rating: 0 }, { rating: 6 }, { rating: 2.5 }, { rating: "3" },
      { price: -1 }, { price: 1.5 }, { price: 2_000_000_000 }, { price: "100" },
      { category: "あ".repeat(21) }, { memo: "あ".repeat(301) },
      { imageUrl: "javascript:alert(1)" }, { imageUrl: "http://example.com/a.png" }, { imageUrl: "data:image/png;base64,AAAA" },
      { productUrl: "javascript:alert(1)" }, { productUrl: "ftp://example.com" }, { productUrl: "https://u:p@example.com/" }, { productUrl: "not a url" },
      { plannedOn: "2026-02-30" }, { purchasedOn: "2026-12-01" }, // 未購入で購入日
    ]) expect((await add("me", o)).status, JSON.stringify(o)).toBe(400);
    expect((await h.call(h.me, "POST", "/api/wishes", { rating: 3 })).status).toBe(400);
  });
  it("価格0円・https画像・http商品URL・購入済みの購入日は登録できる。空文字はnull", async () => {
    const r = await add("me", { name: "ステッカー", price: 0, imageUrl: "https://example.com/a.png", productUrl: "http://example.com/p", category: "雑貨", purchased: true, purchasedOn: "2026-12-01", plannedOn: "" });
    expect(r.status).toBe(201);
    expect(r.body.wish).toMatchObject({ price: 0, purchased: true, purchasedOn: "2026-12-01", plannedOn: null });
    const r2 = await add("me", { name: "空", category: "  ", imageUrl: "", productUrl: "" });
    expect(r2.body.wish).toMatchObject({ category: null, imageUrl: null, productUrl: null });
  });
  it("購入予定日・購入日は、いったん入れても編集で「なし」に戻せる", async () => {
    const w = (await add("me", { name: "日付戻し", plannedOn: "2026-12-24", purchased: true, purchasedOn: "2026-12-20" })).body.wish;
    expect(w).toMatchObject({ plannedOn: "2026-12-24", purchasedOn: "2026-12-20" });
    const u = await h.call(h.me, "PATCH", `/api/wishes/${w.id}`, { ...item({ name: "日付戻し", purchased: true }), plannedOn: null, purchasedOn: null, expectedVersion: w.version });
    expect(u.status).toBe(200);
    expect(u.body.wish).toMatchObject({ plannedOn: null, purchasedOn: null });
  });
  it("認証・CSRF・Originのチェック", async () => {
    expect((await h.call(h.me, "POST", "/api/wishes", item(), { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/wishes", item(), { origin: "http://evil.test" })).status).toBe(403);
    expect((await h.call(h.me, "GET", "/api/wishes", undefined, { noCookie: true })).status).toBe(401);
  });
  it("DBも不正値を拒否する（URLのスキーム・評価・購入日）", async () => {
    const ins = (cols: string, vals: unknown[]) => h.q(`insert into public.wish_items (owner_id, name, ${cols}) values ($1, 'x', ${vals.map((_, i) => "$" + (i + 2)).join(",")})`, [h.me.id, ...vals]);
    await expect(ins("image_url", ["javascript:alert(1)"])).rejects.toThrow();
    await expect(ins("rating", [9])).rejects.toThrow();
    await expect(ins("price", [-5])).rejects.toThrow();
    await expect(ins("purchased_on", ["2026-12-01"])).rejects.toThrow();
  });
});

describe("権限：自分の分だけ編集、相手の分は閲覧のみ", () => {
  let mine = "";
  it("彼氏の分を、りなは閲覧できるが編集・削除は403", async () => {
    const a = await add("me", { name: "りなの物", category: "服" });
    mine = a.body.wish.id;
    const b = await add("partner", { name: "かれの物", category: "ゲーム", rating: 5 });
    const bid = b.body.wish.id;
    const view = await h.call(h.me, "GET", `/api/wishes/${bid}`);
    expect(view.status).toBe(200);
    expect(view.body.wish).toMatchObject({ mine: false, ownerName: "かれ" });
    expect((await h.call(h.me, "PATCH", `/api/wishes/${bid}`, { ...item(), expectedVersion: 1 })).status).toBe(403);
    expect((await h.call(h.me, "DELETE", `/api/wishes/${bid}`)).status).toBe(403);
    expect((await h.call(h.partner, "PATCH", `/api/wishes/${mine}`, { ...item(), expectedVersion: 1 })).status).toBe(403);
    expect((await h.call(h.partner, "DELETE", `/api/wishes/${mine}`)).status).toBe(403);
    expect((await h.q("select count(*)::int c from public.wish_items where id in ($1,$2)", [mine, bid]))[0].c).toBe(2);
  });
  it("一覧の owner で自分/相手を切り替えられる", async () => {
    const mineList = (await list("me", "&owner=me")).body.wishes;
    const theirs = (await list("me", "&owner=partner")).body.wishes;
    expect(mineList.every((w: any) => w.mine)).toBe(true);
    expect(theirs.map((w: any) => w.name)).toEqual(["かれの物"]);
    expect(theirs.every((w: any) => !w.mine)).toBe(true);
  });
  it("編集：本人は更新でき、古いバージョンは409。購入済みにできる", async () => {
    const u = await h.call(h.me, "PATCH", `/api/wishes/${mine}`, { ...item({ name: "りなの物2", purchased: true, purchasedOn: "2026-12-05" }), expectedVersion: 1 });
    expect(u.status).toBe(200);
    expect(u.body.wish).toMatchObject({ name: "りなの物2", purchased: true, purchasedOn: "2026-12-05", version: 2 });
    expect((await h.call(h.me, "PATCH", `/api/wishes/${mine}`, { ...item(), expectedVersion: 1 })).status).toBe(409);
    // 未購入に戻すときは購入日も空にする必要がある
    expect((await h.call(h.me, "PATCH", `/api/wishes/${mine}`, { ...item({ purchased: false, purchasedOn: "2026-12-05" }), expectedVersion: 2 })).status).toBe(400);
    expect((await h.call(h.me, "PATCH", `/api/wishes/${mine}`, { ...item({ purchased: false }), expectedVersion: 2 })).status).toBe(200);
  });
  it("削除は実削除。存在しない・不正IDは404", async () => {
    expect((await h.call(h.me, "DELETE", `/api/wishes/${mine}`)).status).toBe(200);
    expect((await h.q("select count(*)::int c from public.wish_items where id=$1", [mine]))[0].c).toBe(0);
    expect((await h.call(h.me, "DELETE", `/api/wishes/${mine}`)).status).toBe(404);
    expect((await h.call(h.me, "GET", "/api/wishes/not-a-uuid")).status).toBe(404);
  });
});

describe("検索・絞り込み・並び替え", () => {
  beforeAll(async () => {
    await h.q("delete from public.wish_items");
    const rows: [string, number, number | null, string | null, string | null, boolean][] = [
      ["赤いマフラー", 5, 3000, "服", "2026-12-20", false],
      ["青いマフラー", 3, 2500, "服", null, false],
      ["ゲーム機", 4, 30000, "ゲーム", "2026-12-01", false],
      ["100%の本_1", 2, null, "本", null, false],
      ["腕時計", 5, 15000, "雑貨", null, true],
    ];
    for (const [n, r, p, c, pl, pu] of rows)
      await h.q(`insert into public.wish_items (owner_id,name,rating,price,category,planned_on,purchased,purchased_on) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [h.me.id, n, r, p, c, pl, pu, pu ? "2026-11-30" : null]);
  });
  const names = async (qs: string) => (await list("me", qs)).body.wishes.map((w: any) => w.name);
  it("購入状態：既定は未購入のみ", async () => {
    expect((await h.call(h.me, "GET", "/api/wishes")).body.wishes).toHaveLength(4);
    expect(await names("&status=done")).toEqual(["腕時計"]);
    expect(await names("&status=all")).toHaveLength(5);
  });
  it("検索（% と _ は文字として扱う）", async () => {
    expect(await names("&q=マフラー")).toHaveLength(2);
    expect(await names("&q=" + encodeURIComponent("100%"))).toEqual(["100%の本_1"]);
    expect(await names("&q=" + encodeURIComponent("%"))).toEqual(["100%の本_1"]);
    expect(await names("&q=" + encodeURIComponent("'; drop table users; --"))).toEqual([]);
    expect((await h.q("select count(*)::int c from public.users"))[0].c).toBe(2);
  });
  it("カテゴリ・ほしい度・価格帯", async () => {
    expect(await names("&category=" + encodeURIComponent("服"))).toHaveLength(2);
    expect((await names("&ratingMin=5")).sort()).toEqual(["腕時計", "赤いマフラー"].sort());
    expect((await names("&priceMin=2500&priceMax=3000")).sort()).toEqual(["赤いマフラー", "青いマフラー"].sort());
  });
  it("並び替え：ほしい度・価格・購入予定日・名前（空値は最後）", async () => {
    expect((await names("&sort=price&dir=asc")).slice(0, 2)).toEqual(["青いマフラー", "赤いマフラー"]);
    expect((await names("&sort=price&dir=asc")).at(-1)).toBe("100%の本_1");
    expect((await names("&sort=price&dir=desc"))[0]).toBe("ゲーム機");
    expect((await names("&sort=planned&dir=asc")).slice(0, 2)).toEqual(["ゲーム機", "赤いマフラー"]);
    expect((await names("&sort=rating&dir=desc"))[0]).not.toBe("100%の本_1");
    expect((await names("&sort=name&dir=asc"))).toHaveLength(5);
  });
  it("不正な指定は400（SQLに入れない）", async () => {
    for (const qs of ["&sort=name;drop", "&dir=up", "&status=x", "&ratingMin=9", "&priceMin=-1", "&priceMin=abc", "&owner=all", "&q=" + "あ".repeat(51)])
      expect((await list("me", qs)).status, qs).toBe(400);
  });
  it("カテゴリ候補は登録済みのものが返る", async () => {
    const r = await list("partner");
    expect(r.body.categories.sort()).toEqual(["ゲーム", "雑貨", "服", "本"].sort());
  });
});

describe("DBの保護", () => {
  it("wish_items はRLS有効", async () => {
    expect((await h.q(`select relrowsecurity r from pg_class where relname='wish_items'`))[0].r).toBe(true);
  });
});
