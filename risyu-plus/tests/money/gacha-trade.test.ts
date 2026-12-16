/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SALE_PRICE } from "@/lib/gacha/trade";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); await h.call(h.me, "GET", "/api/gacha/dress"); await h.call(h.partner, "GET", "/api/gacha/home"); });
afterAll(async () => { await h.close(); });

const give = (u: string, part: string, count: number) =>
  h.q(`insert into public.gacha_items (user_id, part_id, count) values ($1,$2,$3) on conflict (user_id, part_id) do update set count=$3`, [u, part, count]);
const cnt = async (u: string, p: string) => (await h.q(`select count from public.gacha_items where user_id=$1 and part_id=$2`, [u, p]))[0]?.count ?? 0;
const tickets = async (u: string) => (await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [u]))[0].t as number;
const rarityOf = async (id: string) => (await h.q(`select rarity from public.gacha_parts where id=$1`, [id]))[0].rarity as keyof typeof SALE_PRICE;
const sell = (u: any, items: any[], extra: any = {}) => h.call(u, "POST", "/api/gacha/sell", { items, ...extra });
const ex = (u: any, g: any[], w: any[]) => h.call(u, "POST", "/api/gacha/exchange", { give: g, want: w });
const act = (u: any, id: string, a: string) => h.call(u, "POST", `/api/gacha/exchange/${id}/${a}`, {});

describe("アイテム売却", () => {
  it("価格表：N5 / R10 / SR20 / SSR50 / SECRET100", () => {
    expect(SALE_PRICE).toEqual({ N: 5, R: 10, SR: 20, SSR: 50, SECRET: 100 });
  });
  it("売る数を指定でき、確認（dryRun）は何も変えない。売るとチケットが入り、数が減って履歴が残る", async () => {
    await give(h.me.id, "classical-0", 5);
    const price = SALE_PRICE[await rarityOf("classical-0")];
    const t0 = await tickets(h.me.id);
    const pre = await sell(h.me, [{ partId: "classical-0", qty: 3 }], { dryRun: true });
    expect(pre.status).toBe(200);
    expect(pre.body).toMatchObject({ dryRun: true, total: price * 3 });
    expect([await cnt(h.me.id, "classical-0"), await tickets(h.me.id)]).toEqual([5, t0]);
    const r = await sell(h.me, [{ partId: "classical-0", qty: 3 }], { requestId: randomUUID() });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(price * 3);
    expect([await cnt(h.me.id, "classical-0"), await tickets(h.me.id)]).toEqual([2, t0 + price * 3]);
    expect((await h.q(`select qty, unit, total from public.gacha_sales where user_id=$1 and part_id='classical-0'`, [h.me.id]))[0]).toMatchObject({ qty: 3, unit: price, total: price * 3 });
    const last = (await h.q(`select reason, delta, balance_after from public.gacha_ledger where user_id=$1 order by seq desc limit 1`, [h.me.id]))[0];
    expect(last).toMatchObject({ reason: "sale", delta: price * 3, balance_after: t0 + price * 3 });
    expect((await h.call(h.me, "GET", "/api/gacha/sales")).body.sales[0]).toMatchObject({ partId: "classical-0", qty: 3 });
  });
  it("同じ操作を再送しても、二重にチケットは入らない", async () => {
    await give(h.me.id, "classical-1", 4);
    const id = randomUUID(); const t0 = await tickets(h.me.id);
    const a = await sell(h.me, [{ partId: "classical-1", qty: 2 }], { requestId: id });
    const b = await sell(h.me, [{ partId: "classical-1", qty: 2 }], { requestId: id });
    expect(b.status).toBe(200); expect(b.body.total).toBe(a.body.total);
    expect([await cnt(h.me.id, "classical-1"), await tickets(h.me.id)]).toEqual([2, t0 + a.body.total]);
    // 同時送信も1回だけ
    await give(h.me.id, "classical-2", 4); const id2 = randomUUID(); const t1 = await tickets(h.me.id);
    const rs = await Promise.all([sell(h.me, [{ partId: "classical-2", qty: 1 }], { requestId: id2 }), sell(h.me, [{ partId: "classical-2", qty: 1 }], { requestId: id2 })]);
    expect(rs.every((x) => x.status === 200)).toBe(true);
    expect([await cnt(h.me.id, "classical-2"), (await tickets(h.me.id)) - t1]).toEqual([3, rs[0].body.total]);
  });
  it("持っている数より多くは売れない。持っていない物・不正な個数・同じ物の重複は拒否", async () => {
    await give(h.me.id, "classical-3", 2);
    expect((await sell(h.me, [{ partId: "classical-3", qty: 3 }])).status).toBe(409);
    expect((await sell(h.me, [{ partId: "classical-19", qty: 1 }])).status).toBe(404);
    expect((await sell(h.me, [{ partId: "classical-3", qty: 0 }])).status).toBe(400);
    expect((await sell(h.me, [{ partId: "classical-3", qty: 1 }, { partId: "classical-3", qty: 1 }])).status).toBe(400);
    expect((await sell(h.me, [{ partId: "starter-eyes", qty: 1 }])).status).toBe(404);   // 初期パーツは売れない
    expect(await cnt(h.me.id, "classical-3")).toBe(2);
  });
  it("装備中の1個は売れない（余っている分は売れる）。全部売ると所持が消える", async () => {
    const cat = (await h.q(`select category from public.gacha_parts where id='classical-4'`))[0].category;
    expect(["top", "bottom", "onepiece", "shoes", "acc", "hair_acc", "cheek", "eyes", "mouth", "front_hair", "back_hair"]).toContain(cat);
    await give(h.me.id, "classical-4", 2);
    const eq = cat === "acc" || cat === "hair_acc" ? { slots: {}, acc: ["classical-4"] } : { slots: { [cat]: "classical-4" }, acc: [] };
    expect((await h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: eq })).status).toBe(200);
    expect((await sell(h.me, [{ partId: "classical-4", qty: 2 }])).status).toBe(409);
    expect((await sell(h.me, [{ partId: "classical-4", qty: 1 }])).status).toBe(200);
    expect((await sell(h.me, [{ partId: "classical-4", qty: 1 }])).status).toBe(409);
    expect(await cnt(h.me.id, "classical-4")).toBe(1);
    await h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: { slots: {}, acc: [] } });
    expect((await sell(h.me, [{ partId: "classical-4", qty: 1 }])).status).toBe(200);
    expect(await cnt(h.me.id, "classical-4")).toBe(0);
    expect((await h.q(`select 1 from public.gacha_items where user_id=$1 and part_id='classical-4'`, [h.me.id])).length).toBe(0);
  });
  it("売却履歴は消せない・書き換えられない。相手の持ち物には触れない", async () => {
    await expect(h.q(`delete from public.gacha_sales`)).rejects.toThrow();
    await expect(h.q(`update public.gacha_sales set qty = 1`)).rejects.toThrow();
    await give(h.partner.id, "classical-5", 2);
    expect((await sell(h.me, [{ partId: "classical-5", qty: 1 }])).status).toBe(404);
    expect(await cnt(h.partner.id, "classical-5")).toBe(2);
  });
  it("ダブってもガチャでは自動売却されない", async () => {
    await h.q(`update public.gacha_wallets set tickets=10000 where user_id=$1`, [h.partner.id]);
    const before = await tickets(h.partner.id);
    const r = await h.call(h.partner, "POST", "/api/gacha/draw", { themeId: "classical", count: 10, requestId: randomUUID() });
    expect(r.body.balance).toBe(before - 900);
    expect(r.body.refund).toBeUndefined();
  });
});

describe("二人間の交換", () => {
  it("双方がアイテムを出し合う。複数・個数指定・レアリティ違いもOK。承認まで数は動かない", async () => {
    await give(h.me.id, "fantasy-0", 3); await give(h.me.id, "fantasy-1", 1);
    await give(h.partner.id, "fantasy-2", 2); await give(h.partner.id, "fantasy-3", 1);
    const a = await ex(h.me, [{ partId: "fantasy-0", qty: 2 }, { partId: "fantasy-1", qty: 1 }], [{ partId: "fantasy-2", qty: 2 }]);
    expect(a.status).toBe(201);
    expect([await cnt(h.me.id, "fantasy-0"), await cnt(h.partner.id, "fantasy-2")]).toEqual([3, 2]);
    const view = (await h.call(h.partner, "GET", "/api/gacha/exchange")).body;
    expect(view.incoming).toHaveLength(1);
    expect(view.incoming[0].give.map((l: any) => l.qty).sort()).toEqual([1, 2]);
    (globalThis as any).__ex = a.body.id;
  });
  it("交換中の分は、売却・別の交換・装備に使えない", async () => {
    expect((await sell(h.me, [{ partId: "fantasy-0", qty: 2 }])).status).toBe(409);    // 3個中2個が交換中 → 売れるのは1個
    expect((await sell(h.me, [{ partId: "fantasy-0", qty: 1 }], { dryRun: true })).status).toBe(200);
    expect((await sell(h.me, [{ partId: "fantasy-1", qty: 1 }])).status).toBe(409);
    expect((await ex(h.me, [{ partId: "fantasy-0", qty: 2 }], [{ partId: "fantasy-3", qty: 1 }])).status).toBe(409);
    expect((await ex(h.partner, [{ partId: "fantasy-2", qty: 1 }], [{ partId: "fantasy-0", qty: 1 }])).status).toBe(409);   // 相手側の押さえ（want側）
    expect((await sell(h.partner, [{ partId: "fantasy-2", qty: 1 }])).status).toBe(409);
    const cat = (await h.q(`select category from public.gacha_parts where id='fantasy-1'`))[0].category;
    const eq = cat === "acc" || cat === "hair_acc" ? { slots: {}, acc: ["fantasy-1"] } : { slots: { [cat]: "fantasy-1" }, acc: [] };
    expect((await h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: eq })).status).toBe(409);    // 全部交換中 → 装備できない
  });
  it("申請者は承認できない。承認すると双方が同時に入れ替わり、二重には実行されない。履歴は双方に残る", async () => {
    const id = (globalThis as any).__ex;
    expect((await act(h.me, id, "accept")).status).toBe(403);
    expect((await act(h.partner, id, "cancel")).status).toBe(403);
    const [a, b] = await Promise.all([act(h.partner, id, "accept"), act(h.partner, id, "accept")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([await cnt(h.me.id, "fantasy-0"), await cnt(h.me.id, "fantasy-1"), await cnt(h.me.id, "fantasy-2")]).toEqual([1, 0, 2]);
    expect([await cnt(h.partner.id, "fantasy-0"), await cnt(h.partner.id, "fantasy-1"), await cnt(h.partner.id, "fantasy-2")]).toEqual([2, 1, 0]);
    expect((await act(h.me, id, "cancel")).status).toBe(409);    // 成立後は取り消せない
    expect((await act(h.partner, id, "decline")).status).toBe(409);
    for (const u of [h.me, h.partner]) {
      const r = (await h.call(u, "GET", "/api/gacha/exchange")).body.recent[0];
      expect(r).toMatchObject({ id, status: "completed" });
    }
  });
  it("断る・取り消すと不成立で、数も押さえも元に戻る", async () => {
    await give(h.me.id, "fantasy-4", 2); await give(h.partner.id, "fantasy-5", 2);
    const a = await ex(h.me, [{ partId: "fantasy-4", qty: 2 }], [{ partId: "fantasy-5", qty: 1 }]);
    expect((await act(h.partner, a.body.id, "decline")).status).toBe(200);
    const b = await ex(h.me, [{ partId: "fantasy-4", qty: 2 }], [{ partId: "fantasy-5", qty: 2 }]);
    expect((await act(h.me, b.body.id, "cancel")).status).toBe(200);
    expect((await act(h.partner, b.body.id, "accept")).status).toBe(409);
    expect([await cnt(h.me.id, "fantasy-4"), await cnt(h.partner.id, "fantasy-5")]).toEqual([2, 2]);
    expect((await sell(h.me, [{ partId: "fantasy-4", qty: 2 }], { dryRun: true })).status).toBe(200);   // 押さえは解除されている
    expect((await act(h.me, randomUUID(), "cancel")).status).toBe(404);
  });
  it("承認前に持ち物が減ったら、成立しない（片方だけ失うことはない）", async () => {
    await give(h.me.id, "fantasy-6", 2); await give(h.partner.id, "fantasy-7", 1);
    const a = await ex(h.me, [{ partId: "fantasy-6", qty: 2 }], [{ partId: "fantasy-7", qty: 1 }]);
    await give(h.me.id, "fantasy-6", 1);     // 何かの理由で数が減った
    expect((await act(h.partner, a.body.id, "accept")).status).toBe(409);
    expect([await cnt(h.me.id, "fantasy-6"), await cnt(h.partner.id, "fantasy-7"), await cnt(h.me.id, "fantasy-7"), await cnt(h.partner.id, "fantasy-6")]).toEqual([1, 1, 0, 0]);
    expect((await h.q(`select status from public.gacha_exchanges where id=$1`, [a.body.id]))[0].status).toBe("pending");
  });
  it("入力の検査：空・同じ物同士・持っていない物・個数、チケットは出せない", async () => {
    await give(h.me.id, "fantasy-8", 2); await give(h.partner.id, "fantasy-9", 2);
    const post = (b: any) => h.call(h.me, "POST", "/api/gacha/exchange", b);
    expect((await post({ give: [], want: [{ partId: "fantasy-9", qty: 1 }] })).status).toBe(400);
    expect((await post({ give: [{ partId: "fantasy-8", qty: 1 }], want: [] })).status).toBe(400);
    expect((await post({ give: [{ partId: "fantasy-8", qty: 1 }], want: [{ partId: "fantasy-8", qty: 1 }] })).status).toBe(400);
    expect((await post({ give: [{ partId: "fantasy-8", qty: 3 }], want: [{ partId: "fantasy-9", qty: 1 }] })).status).toBe(409);
    expect((await post({ give: [{ partId: "fantasy-19", qty: 1 }], want: [{ partId: "fantasy-9", qty: 1 }] })).status).toBe(409);
    expect((await post({ give: [{ partId: "fantasy-8", qty: 1 }], want: [{ partId: "fantasy-9", qty: 1 }], tickets: 100 })).status).toBe(201);   // 余計な項目は無視（チケットは動かない）
  });
  it("どちらも売却・交換のあとで、チケットとアイテムの合計が合う", async () => {
    const total = await h.q(`select count(*)::int n from public.gacha_items where count < 1`);
    expect(total[0].n).toBe(0);
    const w = await h.q(`select w.user_id, w.tickets, (select balance_after from public.gacha_ledger l where l.user_id=w.user_id order by seq desc limit 1) last from public.gacha_wallets w`);
    for (const r of w) if (r.last !== null) expect(r.tickets).toBe(r.last);
  });
});
