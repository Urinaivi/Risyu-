/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, manualEntry, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** DBの生の行から残額と相殺の整合を独立に計算し、不変条件を確認する */
async function checkInvariants(label: string) {
  const debts = await h.q("select id, amount, debtor_id, deleted_at from public.debts");
  const pays = await h.q("select debt_id, amount from public.payments where voided_at is null");
  const allocs = await h.q("select a.id, a.offset_id, a.debt_id, a.amount, d.debtor_id from public.offset_allocations a join public.debts d on d.id = a.debt_id");
  const lines = await h.q("select allocation_id, sum(amount)::int s from public.offset_reversal_lines group by allocation_id");
  const reversed = new Map(lines.map((l) => [l.allocation_id, l.s as number]));
  const validOf = (a: any) => a.amount - (reversed.get(a.id) ?? 0);
  for (const d of debts) {
    const paid = pays.filter((p) => p.debt_id === d.id).reduce((s, p) => s + p.amount, 0);
    const alloc = allocs.filter((a) => a.debt_id === d.id).reduce((s, a) => s + validOf(a), 0);
    const expected = d.amount - paid - alloc;
    expect(expected, `${label}: 残額は0以上`).toBeGreaterThanOrEqual(0);
    expect(expected, `${label}: 残額は元の額以下`).toBeLessThanOrEqual(d.amount);
    const dbRem = (await h.q("select public.debt_remaining($1) r", [d.id]))[0].r;
    expect(dbRem, `${label}: DBの残額と独立計算が一致`).toBe(expected);
  }
  const byOffset = new Map<string, Map<string, number>>();
  for (const a of allocs) {
    const m = byOffset.get(a.offset_id) ?? new Map();
    m.set(a.debtor_id, (m.get(a.debtor_id) ?? 0) + validOf(a));
    byOffset.set(a.offset_id, m);
  }
  for (const [id, m] of byOffset) {
    const vals = [...m.values()];
    expect(vals.length, `${label}: 相殺${id}は双方がある`).toBe(2);
    expect(vals[0], `${label}: 相殺${id}の有効額は双方で等しい`).toBe(vals[1]);
  }
}

async function net() {
  return (await h.call(h.me, "GET", "/api/debts")).body.summary.net as number;
}

describe("ランダムな操作列を、実際のDB処理に対して実行する", () => {
  for (const seed of [1, 7, 42]) {
    it(`seed ${seed}：登録・返済・返済取り消し・相殺・取り消しを混ぜて80回。不変条件が常に成り立つ`, async () => {
      const r = rng(seed);
      const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
      const user = () => (r() < 0.5 ? h.me : h.partner);
      const counts = { create: 0, pay: 0, void: 0, offset: 0, reverse: 0 };
      const created: string[] = [];

      for (let i = 0; i < 80; i++) {
        const x = r();
        if (x < 0.3 || created.length < 2) {
          const amount = 1 + Math.floor(r() * 3000);
          const month = String(1 + Math.floor(r() * 12)).padStart(2, "0"), day = String(1 + Math.floor(r() * 28)).padStart(2, "0");
          const res = await h.call(user(), "POST", "/api/debts", {
            title: `r${i}`, memo: "",
            entry: manualEntry({ debtorSide: r() < 0.5 ? "me" : "partner", totalPaid: amount, amount, occurredOn: `2026-${month}-${day}` }),
          });
          expect(res.status).toBe(201);
          created.push(res.body.id); counts.create++;
        } else if (x < 0.5) {
          const open = (await h.call(h.me, "GET", "/api/debts?view=open")).body.debts;
          if (!open.length) continue;
          const d = pick<any>(open);
          const amount = 1 + Math.floor(r() * d.remaining);
          const res = await h.call(user(), "POST", `/api/debts/${d.id}/payments`, { amount, paidOn: "2026-12-03", memo: "" });
          expect(res.status).toBe(201); counts.pay++;
        } else if (x < 0.6) {
          const live = await h.q("select id from public.payments where voided_at is null");
          if (!live.length) continue;
          const res = await h.call(user(), "POST", `/api/payments/${pick(live).id}/void`);
          expect(res.status).toBe(200); counts.void++;
        } else if (x < 0.8) {
          const before = await net();
          const p = (await h.call(h.me, "GET", "/api/offsets/preview")).body;
          if (!p.possible) continue;
          const res = await h.call(user(), "POST", "/api/offsets", { expectedVersion: p.version });
          expect(res.status).toBe(201);
          expect(await net(), "相殺で差引額は変わらない").toBe(before);
          counts.offset++;
        } else {
          const offs = (await h.call(h.me, "GET", "/api/offsets")).body.offsets.filter((o: any) => o.validAmount > 0);
          if (!offs.length) continue;
          const o = pick<any>(offs);
          const detail = (await h.call(h.me, "GET", `/api/offsets/${o.id}`)).body;
          const candidates = detail.allocations.filter((a: any) => a.valid > 0);
          const target = r() < 0.5 ? pick<any>(candidates).debtId : null;
          const before = await net();
          const qs = target ? `?debtId=${target}` : "";
          const p = (await h.call(h.me, "GET", `/api/offsets/${o.id}/reversals/preview${qs}`)).body;
          const lineSum = p.lines.reduce((s: number, l: any) => s + l.amount, 0);
          expect(lineSum, "取り消しは双方で同額").toBe(p.amount * 2);
          const res = await h.call(user(), "POST", `/api/offsets/${o.id}/reversals`, { expectedVersion: p.version, debtId: target });
          expect(res.status).toBe(201);
          expect(await net(), "取り消しで差引額は変わらない").toBe(before);
          counts.reverse++;
        }
        await checkInvariants(`seed ${seed} step ${i}`);
      }
      // 少なくとも、相殺と取り消しが実際に何度か起きている
      expect(counts.offset).toBeGreaterThan(2);
      expect(counts.reverse).toBeGreaterThan(1);

      // すべて取り消すと、元の残額に戻る
      for (const o of (await h.call(h.me, "GET", "/api/offsets")).body.offsets.filter((x: any) => x.validAmount > 0)) {
        const p = (await h.call(h.me, "GET", `/api/offsets/${o.id}/reversals/preview`)).body;
        expect((await h.call(h.me, "POST", `/api/offsets/${o.id}/reversals`, { expectedVersion: p.version })).status).toBe(201);
      }
      for (const p of await h.q("select id from public.payments where voided_at is null")) {
        expect((await h.call(h.me, "POST", `/api/payments/${p.id}/void`)).status).toBe(200);
      }
      await checkInvariants(`seed ${seed} final`);
      const rows = await h.q("select id, amount, public.debt_remaining(id) r from public.debts");
      expect(rows.filter((d) => d.r !== d.amount)).toEqual([]);
    }, 120_000);
  }
});
