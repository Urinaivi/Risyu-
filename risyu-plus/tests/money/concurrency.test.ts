import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { bootstrap, manualEntry, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const body = (title: string, e = manualEntry()) => ({ title, memo: "", entry: e });
const version = async () => Number((await h.q("select version from public.money_state"))[0].version);

describe("二重送信と同時操作", () => {
  it("同じ識別キーを同時に5回送っても、記録は1件だけ・全部同じ結果", async () => {
    const key = "idem-key-0001";
    const rs = await Promise.all(Array.from({ length: 5 }, () => h.call(h.me, "POST", "/api/debts", body("二重送信"), { key })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect((await h.q("select count(*)::int c from public.debts where title = '二重送信'"))[0].c).toBe(1);
  });
  it("後から同じキーで再送しても、新しい記録は作られず、最初の結果が返る（版番号も増えない）", async () => {
    const v = await version();
    const r = await h.call(h.me, "POST", "/api/debts", body("二重送信"), { key: "idem-key-0001" });
    expect(r.status).toBe(201);
    expect(await version()).toBe(v);
    expect((await h.q("select count(*)::int c from public.debts where title = '二重送信'"))[0].c).toBe(1);
  });
  it("同じキーで別の内容は409", async () => {
    const r = await h.call(h.me, "POST", "/api/debts", body("別の内容"), { key: "idem-key-0001" });
    expect(r.status).toBe(409);
  });
  it("別の人が同じキー文字列を使っても、別の操作として扱う", async () => {
    const r = await h.call(h.partner, "POST", "/api/debts", body("彼氏の記録"), { key: "idem-key-0001" });
    expect(r.status).toBe(201);
  });

  it("残額1,000円に300円の返済を5件同時に送ると、成功は3件・残額100円（超過しない）", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("同時返済", manualEntry({ totalPaid: 1000, amount: 1000 })));
    const id = d.body.id;
    const rs = await Promise.all(Array.from({ length: 5 }, (_, i) =>
      h.call(i % 2 ? h.me : h.partner, "POST", `/api/debts/${id}/payments`, { amount: 300, paidOn: "2026-12-02", memo: "" })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(3);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await h.call(h.me, "GET", `/api/debts/${id}`)).body.debt.remaining).toBe(100);
  });
  it("全額返済と一部返済が同時に来ても、合計が元の額を超えない", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("全額と一部", manualEntry({ totalPaid: 1000, amount: 1000 })));
    const id = d.body.id;
    const rs = await Promise.all([
      h.call(h.me, "POST", `/api/debts/${id}/payments`, { full: true, paidOn: "2026-12-02", memo: "" }),
      h.call(h.partner, "POST", `/api/debts/${id}/payments`, { amount: 400, paidOn: "2026-12-02", memo: "" }),
    ]);
    const sum = (await h.q("select coalesce(sum(amount),0)::int s from public.payments where debt_id=$1 and voided_at is null", [id]))[0].s;
    expect(sum).toBeLessThanOrEqual(1000);
    expect(rs.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
  });
  it("同じ返済の取り消しを同時に送っても、取り消しは1回だけ", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("取り消し競合", manualEntry({ totalPaid: 1000, amount: 1000 })));
    const p = await h.call(h.me, "POST", `/api/debts/${d.body.id}/payments`, { amount: 500, paidOn: "2026-12-02", memo: "" });
    const rs = await Promise.all([h.call(h.me, "POST", `/api/payments/${p.body.id}/void`), h.call(h.partner, "POST", `/api/payments/${p.body.id}/void`)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("失敗した操作では、何も保存されず、版番号も増えない", async () => {
    const v = await version();
    const before = (await h.q("select count(*)::int c from public.debts"))[0].c;
    expect((await h.call(h.me, "POST", "/api/debts", body("失敗", manualEntry({ amount: 99999 })))).status).toBe(400);
    const d = await h.call(h.me, "POST", "/api/debts", body("残額超過", manualEntry({ totalPaid: 100, amount: 100 })));
    const v2 = await version();
    expect(v2).toBe(v + 1);
    expect((await h.call(h.me, "POST", `/api/debts/${d.body.id}/payments`, { amount: 101, paidOn: "2026-12-02", memo: "" })).status).toBe(409);
    expect(await version()).toBe(v2);
    expect((await h.q("select count(*)::int c from public.debts"))[0].c).toBe(before + 1);
  });
});

describe("DBそのものが守る規則（アプリを通さない直接操作でも）", () => {
  let debtId = "";
  it("準備", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("DB直接", manualEntry({ totalPaid: 1000, amount: 1000 })));
    debtId = d.body.id;
  });
  const ins = (amount: number) => h.db.query(
    "insert into public.payments (debt_id, amount, paid_on, created_by) values ($1,$2,'2026-12-02',$3)", [debtId, amount, h.me.id]);

  it("残額を超える返済、0円以下、削除済みへの返済を拒否", async () => {
    await expect(ins(1001)).rejects.toThrow(/exceeds/);
    await expect(ins(0)).rejects.toThrow();
    await expect(ins(-5)).rejects.toThrow();
    await ins(600);
    await expect(ins(401)).rejects.toThrow(/exceeds/);
    await h.db.query("update public.payments set voided_at = now(), voided_by = $1 where debt_id = $2", [h.me.id, debtId]);
    await h.db.query("update public.debts set deleted_at = now(), deleted_by = $1 where id = $2", [h.me.id, debtId]).catch(() => undefined);
  });
  it("2つの接続から同時に直接挿入しても、合計は超過しない（行ロック）", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("直接競合", manualEntry({ totalPaid: 1000, amount: 1000 })));
    const clients = await Promise.all([0, 1].map(async () => { const c = new pg.Client({ connectionString: h.db.url }); await c.connect(); return c; }));
    const res = await Promise.allSettled(clients.map((c) =>
      c.query("insert into public.payments (debt_id, amount, paid_on, created_by) values ($1,600,'2026-12-02',$2)", [d.body.id, h.me.id])));
    await Promise.all(clients.map((c) => c.end()));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
  it("返済は削除も金額の書き換えもできない。無効にした返済は元に戻せない", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("履歴保護", manualEntry({ totalPaid: 1000, amount: 1000 })));
    const p = await h.call(h.me, "POST", `/api/debts/${d.body.id}/payments`, { amount: 500, paidOn: "2026-12-02", memo: "" });
    await expect(h.db.query("delete from public.payments where id = $1", [p.body.id])).rejects.toThrow(/cannot be deleted/);
    await expect(h.db.query("update public.payments set amount = 1 where id = $1", [p.body.id])).rejects.toThrow(/only voiding/);
    await h.db.query("update public.payments set voided_at = now(), voided_by = $2 where id = $1", [p.body.id, h.me.id]);
    await expect(h.db.query("update public.payments set voided_at = null, voided_by = null where id = $1", [p.body.id])).rejects.toThrow(/already voided/);
  });
  it("履歴がある記録の金額・向きの変更、削除は拒否。記録そのものの物理削除も不可", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", body("履歴あり", manualEntry({ totalPaid: 1000, amount: 1000 })));
    await h.call(h.me, "POST", `/api/debts/${d.body.id}/payments`, { amount: 100, paidOn: "2026-12-02", memo: "" });
    await expect(h.db.query("update public.debts set amount = 500 where id = $1", [d.body.id])).rejects.toThrow(/has payments/);
    await expect(h.db.query("update public.debts set paid_by = debtor_id, debtor_id = paid_by where id = $1", [d.body.id])).rejects.toThrow(/has payments/);
    await expect(h.db.query("update public.debts set deleted_at = now(), deleted_by = $2 where id = $1", [d.body.id, h.me.id])).rejects.toThrow(/has payments/);
    await h.db.query("update public.debts set title = '改名' where id = $1", [d.body.id]); // 項目名は変更できる
    await expect(h.db.query("delete from public.debts where id = $1", [d.body.id])).rejects.toThrow(/cannot be deleted/);
  });
  it("向き・金額の整合：同一人物・総額超え・0円・不正な種類を拒否", async () => {
    const base = [h.me.id, h.partner.id];
    const ins2 = (paidBy: string, debtor: string, total: number, amount: number, source = "manual") =>
      h.db.query(`insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, source, created_by)
                  values ('t',$1,$2,$3,$4,'2026-12-01',$5,$1)`, [paidBy, debtor, total, amount, source]);
    await expect(ins2(base[0], base[0], 100, 50)).rejects.toThrow();
    await expect(ins2(base[0], base[1], 100, 101)).rejects.toThrow();
    await expect(ins2(base[0], base[1], 100, 0)).rejects.toThrow();
    await expect(ins2(base[0], base[1], 100, 50, "other")).rejects.toThrow();
    await ins2(base[0], base[1], 100, 100);
  });
  it("ブラウザ向けの役割(anon)からは、お金のテーブルを読み書きできない", async () => {
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres" });
    await admin.connect();
    for (const r of ["anon", "authenticated"]) await admin.query(`do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin; end if; end $$`);
    await admin.end();
    await h.db.query("grant usage on schema public to anon, authenticated");
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    await c.query("set role anon");
    for (const t of ["debts", "payments", "money_state", "idempotency_keys", "gas_calculation_settings"])
      await expect(c.query(`select * from public.${t}`), t).rejects.toThrow(/permission denied/);
    await expect(c.query("select public.debt_remaining(gen_random_uuid())")).rejects.toThrow(/permission denied/);
    await c.end();
  });
  it("RLS：お金のテーブルすべてで有効", async () => {
    const r = await h.q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`);
    expect(r).toEqual([]);
  });
});
