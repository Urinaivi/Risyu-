/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { bootstrap, manualEntry, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

// 視点：h.me（りな）が「自分」。debtorSide: "me" → りなが返す人、"partner" → かれが返す人
const mk = async (debtorSide: "me" | "partner", total: number, amount: number, date: string, title = "t") => {
  const r = await h.call(h.me, "POST", "/api/debts", { title, memo: "", entry: manualEntry({ debtorSide, totalPaid: total, amount, occurredOn: date }) });
  expect(r.status).toBe(201);
  return r.body.id as string;
};
const debt = async (id: string) => (await h.call(h.me, "GET", `/api/debts/${id}`)).body;
const rem = async (id: string) => (await debt(id)).debt.remaining as number;
const preview = async (u = h.me) => (await h.call(u, "GET", "/api/offsets/preview")).body;
const execute = (v: number, u = h.me, key?: string) => h.call(u, "POST", "/api/offsets", { expectedVersion: v }, { key });
const net = async () => (await h.call(h.me, "GET", "/api/debts")).body.summary.net as number;

describe("相殺：設計書の例と規則", () => {
  let big = "", a = "", b = "", offsetId = "";
  it("片方向しか未精算がなければ、相殺できない", async () => {
    big = await mk("me", 3500, 3500, "2026-11-01", "3500円");
    const p = await preview();
    expect(p.possible).toBe(false);
    expect((await execute(p.version)).status).toBe(409);
    expect(await rem(big)).toBe(3500);
  });
  it("3,500円 対 1,200円と800円：相殺額2,000円。確認画面に向き・金額・明細が出る", async () => {
    a = await mk("partner", 1200, 1200, "2026-11-02", "1200円");
    b = await mk("partner", 800, 800, "2026-11-03", "800円");
    const p = await preview();
    expect(p).toMatchObject({ possible: true, amount: 2000, netBefore: { debtorName: "りな", amount: 1500 }, netAfter: { debtorName: "りな", amount: 1500 } });
    expect(p.lines.map((l: any) => [l.title, l.remaining, l.allocate, l.after])).toEqual([["3500円", 3500, 2000, 1500], ["1200円", 1200, 1200, 0], ["800円", 800, 800, 0]]);
    // 相手の画面でも同じ金額になる
    expect((await preview(h.partner)).amount).toBe(2000);
  });
  it("実行すると、3,500円の記録に1,500円残り、差引は変わらない。履歴ができる", async () => {
    const before = await net();
    const p = await preview();
    const r = await execute(p.version);
    expect(r.status).toBe(201);
    offsetId = r.body.id;
    expect([await rem(big), await rem(a), await rem(b)]).toEqual([1500, 0, 0]);
    expect(await net()).toBe(before);
    const list = (await h.call(h.partner, "GET", "/api/offsets")).body.offsets;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ amount: 2000, validAmount: 2000, status: "active" });
    const d = (await h.call(h.me, "GET", `/api/offsets/${offsetId}`)).body;
    expect(d.allocations.map((x: any) => [x.title, x.allocated, x.valid])).toEqual([["3500円", 2000, 2000], ["1200円", 1200, 1200], ["800円", 800, 800]]);
    expect((await debt(big)).offsets).toHaveLength(1);
    expect((await debt(a)).debt.status).toBe("settled");
  });
  it("相殺済みの記録は、項目名とメモ以外を編集できず削除もできない", async () => {
    const d = (await debt(a)).debt;
    expect((await h.call(h.me, "PATCH", `/api/debts/${a}`, { expectedVersion: d.version, title: "x", memo: "", entry: manualEntry() })).status).toBe(409);
    expect((await h.call(h.me, "DELETE", `/api/debts/${a}`, undefined, { key: null })).status).toBe(409);
    expect((await h.call(h.me, "PATCH", `/api/debts/${a}`, { expectedVersion: d.version, title: "1200円（改）", memo: "" })).status).toBe(200);
  });
  it("相殺で残額が減った記録には、残額を超える返済ができない", async () => {
    const pay = (amount: number) => h.call(h.partner, "POST", `/api/debts/${big}/payments`, { amount, paidOn: "2026-12-03", memo: "" });
    expect((await pay(1501)).status).toBe(409);
    expect((await pay(500)).status).toBe(201);
    // 後で取り消すので戻しておく
    const pid = (await debt(big)).payments[0].id;
    expect((await h.call(h.me, "POST", `/api/payments/${pid}/void`)).status).toBe(200);
  });
  it("800円の記録を取り消すと、800円と2,300円が未精算になり、差引は1,500円のまま", async () => {
    const before = await net();
    const p = (await h.call(h.me, "GET", `/api/offsets/${offsetId}/reversals/preview?debtId=${b}`)).body;
    expect(p.amount).toBe(800);
    expect(p.lines.map((l: any) => [l.title, l.amount, l.remainingBefore, l.remainingAfter])).toEqual([["800円", 800, 0, 800], ["3500円", 800, 1500, 2300]]);
    const r = await h.call(h.partner, "POST", `/api/offsets/${offsetId}/reversals`, { expectedVersion: p.version, debtId: b });
    expect(r.status).toBe(201);
    expect([await rem(big), await rem(a), await rem(b)]).toEqual([2300, 0, 800]);
    expect(await net()).toBe(before);
    expect((await h.call(h.me, "GET", `/api/offsets/${offsetId}`)).body).toMatchObject({ status: "partial", validAmount: 1200 });
  });
  it("同じ記録をもう一度取り消すことはできない", async () => {
    const r = await h.call(h.me, "GET", `/api/offsets/${offsetId}/reversals/preview?debtId=${b}`);
    expect(r.status).toBe(409);
    expect((await h.call(h.me, "GET", `/api/offsets/${offsetId}/reversals/preview?debtId=00000000-0000-4000-8000-000000000000`)).status).toBe(404);
  });
  it("相殺全体を取り消すと、相殺で減った分がすべて戻る", async () => {
    const p = (await h.call(h.me, "GET", `/api/offsets/${offsetId}/reversals/preview`)).body;
    expect(p.amount).toBe(1200);
    expect((await h.call(h.me, "POST", `/api/offsets/${offsetId}/reversals`, { expectedVersion: p.version })).status).toBe(201);
    expect([await rem(big), await rem(a), await rem(b)]).toEqual([3500, 1200, 800]);
    expect((await h.call(h.me, "GET", `/api/offsets/${offsetId}`)).body).toMatchObject({ status: "reversed", validAmount: 0 });
    expect((await h.call(h.me, "GET", `/api/offsets/${offsetId}/reversals/preview`)).status).toBe(409);
    expect((await debt(a)).debt.hasHistory).toBe(false);
    // 履歴が消えたので、全項目を編集できる
    const d = (await debt(a)).debt;
    expect((await h.call(h.me, "PATCH", `/api/debts/${a}`, { expectedVersion: d.version, title: "x", memo: "", entry: manualEntry({ debtorSide: "partner", totalPaid: 1300, amount: 1300 }) })).status).toBe(200);
    expect(await rem(a)).toBe(1300);
  });
});

describe("一部返済済みの記録・確認後の変更・二重実行", () => {
  it("一部返済済みの記録は、残額だけを相殺する", async () => {
    // 前のテストの記録をすべて非表示にして、まっさらにする
    for (const d of (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts) await h.call(h.me, "DELETE", `/api/debts/${d.id}`, undefined, { key: null });
    const x = await mk("me", 1000, 1000, "2026-11-01");
    const y = await mk("partner", 900, 900, "2026-11-02");
    await h.call(h.partner, "POST", `/api/debts/${y}/payments`, { amount: 400, paidOn: "2026-12-03", memo: "" });
    const p = await preview();
    expect(p.amount).toBe(500);
    expect(p.lines.map((l: any) => [l.remaining, l.allocate])).toEqual([[1000, 500], [500, 500]]);
    expect((await execute(p.version)).status).toBe(201);
    expect([await rem(x), await rem(y)]).toEqual([500, 0]);
  });
  it("確認したあとにお金の情報が変わっていたら、実行は中止され、何も保存されない", async () => {
    await mk("partner", 300, 300, "2026-11-05");
    const p = await preview();
    expect(p.possible).toBe(true);
    await mk("partner", 50, 50, "2026-11-06"); // 確認後の変更
    const before = (await h.q("select count(*)::int c from public.offset_transactions"))[0].c;
    const r = await execute(p.version);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("変わりました");
    expect((await h.q("select count(*)::int c from public.offset_transactions"))[0].c).toBe(before);
  });
  it("同じ識別キーで同時に3回送っても、相殺は1回だけ。キーが違っても、同じ確認からの二重実行は1回だけ", async () => {
    const p = await preview();
    const before = (await h.q("select count(*)::int c from public.offset_transactions"))[0].c;
    const same = await Promise.all([0, 1, 2].map(() => execute(p.version, h.me, "offset-key-0001")));
    expect(same.every((r) => r.status === 201)).toBe(true);
    expect(new Set(same.map((r) => r.body.id)).size).toBe(1);
    expect((await h.q("select count(*)::int c from public.offset_transactions"))[0].c).toBe(before + 1);
    await mk("me", 400, 400, "2026-11-07");
    await mk("partner", 400, 400, "2026-11-07");
    const p2 = await preview();
    const diff = await Promise.all([execute(p2.version, h.me), execute(p2.version, h.partner)]);
    expect(diff.map((r) => r.status).sort()).toEqual([201, 409]);
  });
  it("未ログイン・CSRFなし・識別キーなし・不正な版番号は拒否", async () => {
    expect((await h.call(h.me, "GET", "/api/offsets/preview", undefined, { noCookie: true })).status).toBe(401);
    expect((await h.call(h.me, "POST", "/api/offsets", { expectedVersion: 1 }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/offsets", { expectedVersion: 1 }, { key: null })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/offsets", { expectedVersion: "x" })).status).toBe(400);
    expect((await h.call(h.me, "GET", "/api/offsets/not-a-uuid")).status).toBe(404);
  });
});

describe("DBそのものが守る規則（相殺）", () => {
  let o = "", d1 = "", d2 = "";
  it("準備：1,000円（りな）対 1,000円（かれ）を相殺", async () => {
    for (const d of (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts) {
      // 残っている相殺を戻すのは大変なので、新しいDB状態は作らず、新しい記録で試す
      void d;
    }
    d1 = await mk("me", 1000, 1000, "2027-01-01", "d1");
    d2 = await mk("partner", 1000, 1000, "2027-01-02", "d2");
    // 他の未精算記録があるので、直接SQLで相殺を作る（ふつうの手順を通さない）
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    await c.query("begin");
    o = (await c.query("insert into public.offset_transactions (amount, executed_by) values (1000, $1) returning id", [h.me.id])).rows[0].id;
    await c.query("insert into public.offset_allocations (offset_id, debt_id, seq, amount) values ($1,$2,1,1000), ($1,$3,2,1000)", [o, d1, d2]);
    await c.query("commit");
    await c.end();
    expect(await rem(d1)).toBe(0);
  });
  it("追記のみ：相殺・割当・取り消しの変更と削除は禁止", async () => {
    await expect(h.db.query("update public.offset_transactions set amount = 1 where id = $1", [o])).rejects.toThrow(/append-only/);
    await expect(h.db.query("delete from public.offset_transactions where id = $1", [o])).rejects.toThrow(/append-only/);
    await expect(h.db.query("update public.offset_allocations set amount = 1 where offset_id = $1", [o])).rejects.toThrow(/append-only/);
    await expect(h.db.query("delete from public.offset_allocations where offset_id = $1", [o])).rejects.toThrow(/append-only/);
  });
  it("双方の割当が揃わない相殺（片側だけ・合計不一致・割当なし）はコミットできない", async () => {
    const tryTx = async (sql: string[]) => {
      const c = new pg.Client({ connectionString: h.db.url });
      await c.connect();
      try {
        await c.query("begin");
        for (const s of sql) await c.query(s);
        await c.query("commit");
        return "ok";
      } catch (e) { await c.query("rollback").catch(() => undefined); return (e as Error).message; }
      finally { await c.end(); }
    };
    const x = await mk("me", 500, 500, "2027-02-01"), y = await mk("partner", 500, 500, "2027-02-02");
    const me = h.me.id;
    expect(await tryTx([`insert into public.offset_transactions (amount, executed_by) values (500, '${me}')`])).toMatch(/not balanced/);
    expect(await tryTx([
      `with o as (insert into public.offset_transactions (amount, executed_by) values (500, '${me}') returning id)
       insert into public.offset_allocations (offset_id, debt_id, seq, amount) select id, '${x}'::uuid, 1, 500 from o`])).toMatch(/not balanced/);
    expect(await tryTx([
      `with o as (insert into public.offset_transactions (amount, executed_by) values (500, '${me}') returning id)
       insert into public.offset_allocations (offset_id, debt_id, seq, amount) select id, '${x}'::uuid, 1, 500 from o union all select id, '${y}'::uuid, 2, 400 from o`])).toMatch(/not balanced/);
    expect(await rem(x)).toBe(500);
  });
  it("残額を超える割当・削除済みの記録への割当は拒否", async () => {
    const z = await mk("me", 100, 100, "2027-03-01");
    const w = await mk("partner", 100, 100, "2027-03-02");
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    await c.query("begin");
    const oid = (await c.query("insert into public.offset_transactions (amount, executed_by) values (200, $1) returning id", [h.me.id])).rows[0].id;
    await expect(c.query("insert into public.offset_allocations (offset_id, debt_id, seq, amount) values ($1,$2,1,200)", [oid, z])).rejects.toThrow(/exceeds remaining/);
    await c.query("rollback");
    await c.end();
    await h.call(h.me, "DELETE", `/api/debts/${w}`, undefined, { key: null });
    const c2 = new pg.Client({ connectionString: h.db.url });
    await c2.connect();
    await c2.query("begin");
    const oid2 = (await c2.query("insert into public.offset_transactions (amount, executed_by) values (100, $1) returning id", [h.me.id])).rows[0].id;
    await expect(c2.query("insert into public.offset_allocations (offset_id, debt_id, seq, amount) values ($1,$2,1,100)", [oid2, w])).rejects.toThrow(/deleted/);
    await c2.query("rollback");
    await c2.end();
  });
  it("取り消しは、割当額を超えて戻せず、双方の額が揃わなければコミットできない", async () => {
    const alloc = (await h.q("select a.id, d.title from public.offset_allocations a join public.debts d on d.id = a.debt_id where a.offset_id = $1 order by a.seq", [o]));
    const run = async (sql: string[]) => {
      const c = new pg.Client({ connectionString: h.db.url });
      await c.connect();
      try { await c.query("begin"); for (const s of sql) await c.query(s); await c.query("commit"); return "ok"; }
      catch (e) { await c.query("rollback").catch(() => undefined); return (e as Error).message; }
      finally { await c.end(); }
    };
    const me = h.me.id;
    // 片側だけ戻す
    expect(await run([
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ('${o}', 300, '${me}') returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select id, '${alloc[0].id}'::uuid, 600 from r`])).toMatch(/do not match|not balanced/);
    // 割当額を超える
    expect(await run([
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ('${o}', 1100, '${me}') returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select id, '${alloc[0].id}'::uuid, 1100 from r`])).toMatch(/exceeds allocation/);
    // 正しい取り消し（双方300円）
    expect(await run([
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ('${o}', 300, '${me}') returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select id, '${alloc[0].id}'::uuid, 300 from r union all select id, '${alloc[1].id}'::uuid, 300 from r`])).toBe("ok");
    expect(await rem(d1)).toBe(300);
    expect(await rem(d2)).toBe(300);
    // 戻しすぎ（残り700円に対して800円）
    expect(await run([
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ('${o}', 800, '${me}') returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select id, '${alloc[0].id}'::uuid, 800 from r union all select id, '${alloc[1].id}'::uuid, 800 from r`])).toMatch(/exceeds allocation/);
    // 別の相殺の割当は指定できない
    const other = (await h.q("select a.id from public.offset_allocations a where a.offset_id <> $1 limit 1", [o]))[0];
    expect(await run([
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ('${o}', 10, '${me}') returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select id, '${other.id}'::uuid, 20 from r`])).toMatch(/another offset/);
  });
  it("RLS・権限：相殺のテーブルも anon から読み書きできない", async () => {
    const r = await h.q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`);
    expect(r).toEqual([]);
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres" });
    await admin.connect();
    for (const role of ["anon", "authenticated"]) await admin.query(`do $$ begin if not exists (select 1 from pg_roles where rolname='${role}') then create role ${role} nologin; end if; end $$`);
    await admin.end();
    await h.db.query("grant usage on schema public to anon, authenticated");
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    await c.query("set role anon");
    for (const t of ["offset_transactions", "offset_allocations", "offset_reversals", "offset_reversal_lines"])
      await expect(c.query(`select * from public.${t}`), t).rejects.toThrow(/permission denied/);
    await c.end();
  });
});
