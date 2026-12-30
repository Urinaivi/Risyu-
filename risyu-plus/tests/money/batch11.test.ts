/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString("base64");

describe("お金の記録の時分", () => {
  const entry = (extra: any = {}) => ({ kind: "manual", occurredOn: "2026-12-10", debtorSide: "partner", totalPaid: 3001, amount: 1501, ...extra });
  it("時分つきで登録・取得・並び替え。時分なしの古い送り方も通る", async () => {
    const a = await h.call(h.me, "POST", "/api/debts", { title: "朝", memo: "", entry: entry({ occurredTime: "08:05" }) });
    const b = await h.call(h.me, "POST", "/api/debts", { title: "夜", memo: "", entry: entry({ occurredTime: "21:30" }) });
    const c = await h.call(h.me, "POST", "/api/debts", { title: "古い形式", memo: "", entry: entry() });
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    const list = (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts;
    expect(list.map((d: any) => [d.title, d.occurredTime])).toEqual([["夜", "21:30"], ["朝", "08:05"], ["古い形式", null]]);
  });
  it("不正な時刻は400。編集で時分を変えられる", async () => {
    for (const t of ["24:00", "9:5", "12:60", "abc", 1230])
      expect((await h.call(h.me, "POST", "/api/debts", { title: "x", memo: "", entry: entry({ occurredTime: t }) })).status).toBe(400);
    const list = (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts;
    const d = list.find((x: any) => x.title === "朝");
    const r = await h.call(h.me, "PATCH", `/api/debts/${d.id}`, { expectedVersion: d.version, title: "朝", memo: "", entry: entry({ occurredTime: "07:00" }) });
    expect(r.status).toBe(200);
    expect((await h.call(h.me, "GET", `/api/debts/${d.id}`)).body.debt.occurredTime).toBe("07:00");
  });
  it("返済の履歴がある記録は、時分も変えられない（DBが止める）", async () => {
    const d = (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts.find((x: any) => x.title === "夜");
    const p = await h.call(h.partner, "POST", `/api/debts/${d.id}/payments`, { amount: 100, paidOn: "2026-12-11", memo: "" });
    expect(p.status).toBe(201);
    await expect(h.q("update public.debts set occurred_time = '01:00' where id = $1", [d.id])).rejects.toThrow(/debt has payments/);
  });
});

describe("ガソリン代の距離テンプレ", () => {
  it("追加・一覧・削除。二人で共通。入力チェックあり", async () => {
    expect((await h.call(h.me, "GET", "/api/gas-routes", undefined, { noCookie: true })).status).toBe(401);
    const a = await h.call(h.me, "POST", "/api/gas-routes", { name: "しゅと家⇔りな家往復", distance: "34.0" });
    expect(a.status).toBe(201);
    await h.call(h.partner, "POST", "/api/gas-routes", { name: "しゅと家⇔AOAO往復", distance: "８.４" });
    const list = (await h.call(h.partner, "GET", "/api/gas-routes")).body.routes;
    expect(list.map((r: any) => [r.name, r.distanceTenths])).toEqual([["しゅと家⇔りな家往復", 340], ["しゅと家⇔AOAO往復", 84]]);
    for (const b of [{ name: "", distance: "1" }, { name: "あ".repeat(31), distance: "1" }, { name: "x", distance: "0" }, { name: "x", distance: "1.25" }, { name: "x", distance: "abc" }, { name: "x" }])
      expect((await h.call(h.me, "POST", "/api/gas-routes", b)).status, JSON.stringify(b)).toBe(400);
    expect((await h.call(h.me, "DELETE", `/api/gas-routes/${a.body.route.id}`)).status).toBe(200);
    expect((await h.call(h.me, "DELETE", `/api/gas-routes/${a.body.route.id}`)).status).toBe(404);
    expect((await h.call(h.me, "DELETE", "/api/gas-routes/xyz")).status).toBe(404);
    expect((await h.call(h.me, "GET", "/api/gas-routes")).body.routes).toHaveLength(1);
  });
  it("ガソリン代も時分つきで登録できる", async () => {
    const r = await h.call(h.me, "POST", "/api/debts", { title: "ガソリン代", memo: "", entry: { kind: "gas", occurredOn: "2026-12-12", occurredTime: "18:45", accountantSide: "me", bearer: "accountant", distance: "34.0", efficiency: "15.0", price: "170.0" } });
    expect(r.status).toBe(201);
    expect((await h.call(h.me, "GET", `/api/debts/${r.body.id}`)).body.debt).toMatchObject({ occurredTime: "18:45", source: "gas" });
  });
});

describe("ほしいものの画像（アップロード）", () => {
  it("保存→URL→表示。ほしいものに使える。未ログインは見られない", async () => {
    const up = await h.call(h.me, "POST", "/api/wish-images", { data: `data:image/jpeg;base64,${JPEG}` });
    expect(up.status).toBe(201);
    expect(up.body.url).toMatch(/^\/api\/wish-images\/[0-9a-f-]{36}$/);
    const img = await h.call(h.partner, "GET", up.body.url);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(img.raw.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect((await h.call(h.partner, "GET", up.body.url, undefined, { noCookie: true })).status).toBe(401);
    const w = await h.call(h.me, "POST", "/api/wishes", { name: "かばん", rating: 3, imageUrl: up.body.url });
    expect(w.status).toBe(201);
    expect(w.body.wish.imageUrl).toBe(up.body.url);
  });
  it("JPEG以外・壊れた形式・大きすぎる画像は断る。他のパスのURLは使えない", async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300)]).toString("base64");
    expect((await h.call(h.me, "POST", "/api/wish-images", { data: png })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/wish-images", { data: "!!!" })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/wish-images", { data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300_000)]).toString("base64") })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/wishes", { name: "x", rating: 3, imageUrl: "/api/other/1" })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/wishes", { name: "x", rating: 3, imageUrl: `/api/wish-images/${randomUUID()}` })).status).toBe(201); // 形が正しければ保存できる（表示は404の絵になる）
    expect((await h.call(h.me, "GET", `/api/wish-images/${randomUUID()}`)).status).toBe(404);
    expect((await h.call(h.me, "GET", "/api/wish-images/abc")).status).toBe(404);
  });
  it("使われていない古い画像は、あとで自動で消える（使っている画像は残る）", async () => {
    const used = (await h.call(h.me, "POST", "/api/wish-images", { data: JPEG })).body.url as string;
    const unused = (await h.call(h.me, "POST", "/api/wish-images", { data: JPEG })).body.url as string;
    await h.call(h.me, "POST", "/api/wishes", { name: "使う", rating: 3, imageUrl: used });
    await h.q("update public.wish_images set created_at = now() - interval '2 days'");
    await h.call(h.me, "POST", "/api/wishes", { name: "きっかけ", rating: 3 });
    expect((await h.call(h.me, "GET", used)).status).toBe(200);
    expect((await h.call(h.me, "GET", unused)).status).toBe(404);
  });
});

describe("ポイカツの管理者は しゅと（メンバー側）", () => {
  it("りな（Risyuの管理者）は403、しゅとは使える", async () => {
    expect((await h.call(h.me, "GET", "/api/points/admin")).status).toBe(403);
    expect((await h.call(h.partner, "GET", "/api/points/admin")).status).toBe(200);
  });
});
