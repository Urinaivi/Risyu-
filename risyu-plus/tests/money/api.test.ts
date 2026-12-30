/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, manualEntry, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const create = (u: "me" | "partner", title: string, entry: Record<string, unknown>, extra: Record<string, unknown> = {}, opts = {}) =>
  h.call(h[u], "POST", "/api/debts", { title, memo: "", entry, ...extra }, opts);

describe("アクセス制御と入力", () => {
  it("未ログイン・CSRFなし・別オリジン・識別キーなしは拒否される", async () => {
    expect((await h.call(h.me, "GET", "/api/debts", undefined, { noCookie: true })).status).toBe(401);
    expect((await h.call(h.me, "POST", "/api/debts", { title: "a", entry: manualEntry() }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/debts", { title: "a", entry: manualEntry() }, { origin: "http://evil.test" })).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/debts", { title: "a", entry: manualEntry() }, { key: null })).status).toBe(400);
  });
  it("不正な入力は400（金額・日付・項目名・小数・種類）", async () => {
    for (const e of [
      manualEntry({ amount: 0 }), manualEntry({ amount: 3001 }), manualEntry({ totalPaid: 1.5 }), manualEntry({ totalPaid: "3000" }),
      manualEntry({ occurredOn: "2026-02-30" }), manualEntry({ occurredOn: "2026/12/01" }), manualEntry({ totalPaid: 2_000_000_000 }),
      { kind: "other" },
    ]) expect((await create("me", "x", e)).status, JSON.stringify(e)).toBe(400);
    expect((await create("me", "   ", manualEntry())).status).toBe(400);
    expect((await create("me", "あ".repeat(51), manualEntry())).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/debts", { title: "x", memo: "あ".repeat(201), entry: manualEntry() })).status).toBe(400);
    expect((await h.q("select count(*)::int c from public.debts"))[0].c).toBe(0);
  });
  it("存在しない・不正なIDは404", async () => {
    expect((await h.call(h.me, "GET", "/api/debts/00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await h.call(h.me, "GET", "/api/debts/not-a-uuid")).status).toBe(404);
  });
});

describe("手入力：選んだ「支払う人」の未支払いに追加される", () => {
  it("相手を選ぶと相手の未払いになり、自分を選ぶと自分の未払いになる", async () => {
    const a = await create("me", "ランチ", manualEntry({ debtorSide: "partner", totalPaid: 3000, amount: 1500 }));
    expect(a.status).toBe(201);
    const d = (await h.call(h.me, "GET", `/api/debts/${a.body.id}`)).body.debt;
    expect(d).toMatchObject({ debtorId: h.partner.id, paidBy: h.me.id, totalPaid: 3000, amount: 1500, remaining: 1500, status: "unsettled", source: "manual" });
    // 彼氏が「自分」を支払う人に選ぶ → 彼氏の未払い
    const b = await create("partner", "映画", manualEntry({ debtorSide: "me", totalPaid: 2000, amount: 1000 }));
    const d2 = (await h.call(h.partner, "GET", `/api/debts/${b.body.id}`)).body.debt;
    expect(d2).toMatchObject({ debtorId: h.partner.id, paidBy: h.me.id });
    // 自分が「自分」を選ぶ → 自分の未払い（彼氏が会計者）
    const c = await create("me", "カフェ", manualEntry({ debtorSide: "me", totalPaid: 800, amount: 400 }));
    const d3 = (await h.call(h.me, "GET", `/api/debts/${c.body.id}`)).body.debt;
    expect(d3).toMatchObject({ debtorId: h.me.id, paidBy: h.partner.id });
  });
  it("差引額：二人の画面で向きが逆になり、合計が一致する", async () => {
    const m = (await h.call(h.me, "GET", "/api/debts")).body.summary;
    const p = (await h.call(h.partner, "GET", "/api/debts")).body.summary;
    // 未払い：相手→自分 1500 + 1000、自分→相手 400
    expect(m).toMatchObject({ owedToMe: 2500, iOwe: 400, net: 2100 });
    expect(p).toMatchObject({ owedToMe: 400, iOwe: 2500, net: -2100 });
  });
  it("二人とも記録を編集（項目名・メモ）できる", async () => {
    const list = (await h.call(h.me, "GET", "/api/debts")).body.debts;
    const target = list.find((x: any) => x.title === "ランチ");
    const r = await h.call(h.partner, "PATCH", `/api/debts/${target.id}`, { expectedVersion: target.version, title: "ランチ（改）", memo: "駅前" });
    expect(r.status).toBe(200);
    const after = (await h.call(h.me, "GET", `/api/debts/${target.id}`)).body.debt;
    expect(after).toMatchObject({ title: "ランチ（改）", memo: "駅前", version: target.version + 1 });
  });
});

describe("ガソリン代・割り勘は設計書の例と一致する", () => {
  const gas = (over: Record<string, unknown> = {}) => ({
    kind: "gas", occurredOn: "2026-12-01", accountantSide: "me", bearer: "accountant", distance: "100", efficiency: "15", price: "170", ...over,
  });
  it("100km・15km/L・170円/L：総額1,133円。会計者が端数負担なら返す額566円", async () => {
    const r = await create("me", "ガソリン", gas());
    expect(r.status).toBe(201);
    const d = (await h.call(h.me, "GET", `/api/debts/${r.body.id}`)).body.debt;
    expect(d).toMatchObject({ totalPaid: 1133, amount: 566, paidBy: h.me.id, debtorId: h.partner.id, source: "gas" });
    expect(d.sourceDetail).toMatchObject({ distanceTenths: 1000, efficiencyTenths: 150, priceTenths: 1700, bearer: "accountant", usageHundredths: 667 });
    const r2 = await create("partner", "ガソリン2", gas({ accountantSide: "me", bearer: "other" }));
    const d2 = (await h.call(h.me, "GET", `/api/debts/${r2.body.id}`)).body.debt;
    expect(d2).toMatchObject({ totalPaid: 1133, amount: 567, paidBy: h.partner.id, debtorId: h.me.id });
  });
  it("前回値が二人で共通に保存され、編集できる", async () => {
    expect((await h.call(h.partner, "GET", "/api/gas-settings")).body.settings).toEqual({ distanceTenths: 1000, efficiencyTenths: 150, priceTenths: 1700 });
    expect((await h.call(h.partner, "PUT", "/api/gas-settings", { distance: "12.5", efficiency: "9.9", price: "168.3" }, { key: null })).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gas-settings")).body.settings).toEqual({ distanceTenths: 125, efficiencyTenths: 99, priceTenths: 1683 });
  });
  it("不正な値（小数第2位・0・上限超え・文字）と、0円になる登録は拒否", async () => {
    for (const o of [{ distance: "10.55" }, { efficiency: "0" }, { price: "10000.1" }, { distance: "100001" }, { efficiency: "abc" }, { distance: "-5" }, { efficiency: "100.1" }])
      expect((await create("me", "x", gas(o))).status, JSON.stringify(o)).toBe(400);
    // 総額1円・会計者が端数負担 → 返す額0円
    const zero = await create("me", "x", gas({ distance: "1", efficiency: "10", price: "10", bearer: "accountant" }));
    expect(zero.status).toBe(400);
    expect(zero.body.error.message).toContain("0円");
    // 総額が10億円を超える
    expect((await create("me", "x", gas({ distance: "100000", efficiency: "0.1", price: "10000" }))).status).toBe(400);
  });
  it("割り勘：3,000円と2,000円 → 二人目が一人目へ500円。差が0なら登録できない", async () => {
    const r = await create("me", "夕食", { kind: "split", occurredOn: "2026-12-01", myAmount: 3000, partnerAmount: 2000, bearerSide: "me" });
    const d = (await h.call(h.me, "GET", `/api/debts/${r.body.id}`)).body.debt;
    expect(d).toMatchObject({ totalPaid: 5000, amount: 500, paidBy: h.me.id, debtorId: h.partner.id, source: "split" });
    expect(d.sourceDetail.amounts).toEqual({ [h.me.id]: 3000, [h.partner.id]: 2000 });
    const none = await create("me", "x", { kind: "split", occurredOn: "2026-12-01", myAmount: 1500, partnerAmount: 1500, bearerSide: "me" });
    expect(none.status).toBe(400);
    expect(none.body.error.message).toContain("精算は不要");
    // 一人目が1,001円：一人目が端数負担 → 500円、二人目が負担 → 501円
    const a = await create("me", "a", { kind: "split", occurredOn: "2026-12-01", myAmount: 1001, partnerAmount: 0, bearerSide: "me" });
    const b = await create("me", "b", { kind: "split", occurredOn: "2026-12-01", myAmount: 1001, partnerAmount: 0, bearerSide: "partner" });
    expect((await h.call(h.me, "GET", `/api/debts/${a.body.id}`)).body.debt.amount).toBe(500);
    expect((await h.call(h.me, "GET", `/api/debts/${b.body.id}`)).body.debt.amount).toBe(501);
    // 相手が多く会計した場合は相手が会計者になる
    const c = await create("me", "c", { kind: "split", occurredOn: "2026-12-01", myAmount: 1000, partnerAmount: 3000, bearerSide: "me" });
    expect((await h.call(h.me, "GET", `/api/debts/${c.body.id}`)).body.debt).toMatchObject({ paidBy: h.partner.id, debtorId: h.me.id, amount: 1000 });
  });
  it("ガソリン・割り勘の記録も、履歴がなければ内容を再計算して編集できる", async () => {
    const r = await create("me", "g", gas());
    const v = (await h.call(h.me, "GET", `/api/debts/${r.body.id}`)).body.debt.version;
    const u = await h.call(h.me, "PATCH", `/api/debts/${r.body.id}`, { expectedVersion: v, title: "g2", memo: "", entry: gas({ distance: "200" }) });
    expect(u.status).toBe(200);
    expect((await h.call(h.me, "GET", `/api/debts/${r.body.id}`)).body.debt).toMatchObject({ totalPaid: 2267, amount: 1133 });
    // 種類の変更は不可
    const v2 = v + 1;
    expect((await h.call(h.me, "PATCH", `/api/debts/${r.body.id}`, { expectedVersion: v2, title: "g3", memo: "", entry: manualEntry() })).status).toBe(400);
  });
});

describe("返済：一部・全額・取り消し", () => {
  let id = ""; let version = 0;
  it("準備：3,000円の記録", async () => {
    const r = await create("me", "返済テスト", manualEntry({ totalPaid: 3000, amount: 3000 }));
    id = r.body.id;
  });
  const pay = (u: "me" | "partner", body: Record<string, unknown>, opts = {}) => h.call(h[u], "POST", `/api/debts/${id}/payments`, { paidOn: "2026-12-02", memo: "", ...body }, opts);
  const get = async () => (await h.call(h.me, "GET", `/api/debts/${id}`)).body;
  it("一部返済で残額と状態が変わる", async () => {
    const r = await pay("partner", { amount: 1000 });
    expect(r.status).toBe(201);
    expect(r.body.remaining).toBe(2000);
    expect((await get()).debt).toMatchObject({ remaining: 2000, status: "partial", hasHistory: true });
  });
  it("残額を超える返済・0円・小数は拒否", async () => {
    expect((await pay("me", { amount: 2001 })).status).toBe(409);
    expect((await pay("me", { amount: 0 })).status).toBe(400);
    expect((await pay("me", { amount: 10.5 })).status).toBe(400);
    expect((await pay("me", {})).status).toBe(400);
    expect((await get()).debt.remaining).toBe(2000);
  });
  it("履歴がある記録は、項目名とメモ以外を編集できず、削除もできない", async () => {
    const g = await get(); version = g.debt.version;
    expect((await h.call(h.me, "PATCH", `/api/debts/${id}`, { expectedVersion: version, title: "新", memo: "m", entry: manualEntry() })).status).toBe(409);
    const ok = await h.call(h.me, "PATCH", `/api/debts/${id}`, { expectedVersion: version, title: "返済テスト2", memo: "メモだけ" });
    expect(ok.status).toBe(200);
    expect((await h.call(h.me, "DELETE", `/api/debts/${id}`, undefined, { key: null })).status).toBe(409);
    expect((await get()).debt).toMatchObject({ title: "返済テスト2", amount: 3000, remaining: 2000 });
  });
  it("版番号が古い編集は409", async () => {
    expect((await h.call(h.me, "PATCH", `/api/debts/${id}`, { expectedVersion: version, title: "古い", memo: "" })).status).toBe(409);
  });
  it("「返済済みにする」で残額全部を返済し、精算済みになる／精算済みへの追加返済は不可", async () => {
    const r = await pay("me", { full: true });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ amount: 2000, remaining: 0 });
    expect((await get()).debt).toMatchObject({ remaining: 0, status: "settled" });
    expect((await pay("me", { amount: 1 })).status).toBe(409);
  });
  it("返済を取り消すと残額が戻り、履歴に「取り消し済み」として残る。二人とも実行できる", async () => {
    const before = await get();
    const target = before.payments.find((p: any) => p.amount === 2000);
    const v = await h.call(h.partner, "POST", `/api/payments/${target.id}/void`);
    expect(v.status).toBe(200);
    expect(v.body.remaining).toBe(2000);
    const after = await get();
    expect(after.debt).toMatchObject({ remaining: 2000, status: "partial" });
    const row = after.payments.find((p: any) => p.id === target.id);
    expect(row.voidedAt).toBeTruthy();
    expect(row.voidedByName).toBe("かれ");
    expect(after.payments).toHaveLength(2);
    expect((await h.call(h.me, "POST", `/api/payments/${target.id}/void`)).status).toBe(409);
  });
  it("すべて取り消すと、全項目の編集と削除ができる。削除済みは一覧から消え、削除済み表示に残る", async () => {
    const g = await get();
    const live = g.payments.find((p: any) => !p.voidedAt);
    await h.call(h.me, "POST", `/api/payments/${live.id}/void`);
    const g2 = await get();
    expect(g2.debt).toMatchObject({ remaining: 3000, hasHistory: false });
    const ed = await h.call(h.me, "PATCH", `/api/debts/${id}`, { expectedVersion: g2.debt.version, title: "全項目", memo: "", entry: manualEntry({ totalPaid: 4000, amount: 3500 }) });
    expect(ed.status).toBe(200);
    expect((await h.call(h.partner, "DELETE", `/api/debts/${id}`, undefined, { key: null })).status).toBe(200);
    expect((await h.call(h.partner, "DELETE", `/api/debts/${id}`, undefined, { key: null })).status).toBe(200); // 繰り返しても同じ
    const open = (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts.map((d: any) => d.id);
    const del = (await h.call(h.me, "GET", "/api/debts?view=deleted")).body.debts.map((d: any) => d.id);
    expect(open).not.toContain(id);
    expect(del).toContain(id);
    expect((await h.q("select count(*)::int c from public.payments where debt_id = $1", [id]))[0].c).toBe(2); // 返済履歴もDBに残る
    expect((await pay("me", { amount: 1 })).status).toBe(409); // 削除済みには返済できない
    expect((await h.call(h.me, "PATCH", `/api/debts/${id}`, { expectedVersion: 99, title: "x", memo: "" })).status).toBe(409);
  });
});
