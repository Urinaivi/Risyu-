/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jstToday } from "@/lib/date";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); });
afterAll(async () => { await h.close(); });
const today = jstToday();
const quests = async (u: any) => (await h.call(u, "GET", "/api/gacha/home")).body.quests as { id: string; label: string; reward: number }[];

describe("クエストの一覧と、毎日3個のランダム選択", () => {
  it("初めは10個の一覧から3個が選ばれ、二人とも同じ内容。同じ日は何度見ても変わらない", async () => {
    const a = await quests(h.me); const b = await quests(h.partner); const c = await quests(h.me);
    const days = (await h.q(`select quest_id from public.gacha_quest_days where day=$1`, [today])).map((r: any) => r.quest_id);
    expect(days).toHaveLength(3);                      // 選ばれるのは3個。「未支払いを払う」は、未支払いが無い人には見えない
    const shown = days.filter((id: string) => id !== "unpaid").sort();
    // 「未払いを払う」が出ない人にも、ほかのクエストで補って、毎日かならず3個になる
    expect(a).toHaveLength(3); expect(b).toHaveLength(3);
    for (const x of [a, b]) { expect(x.map((q) => q.id)).toEqual(expect.arrayContaining(shown)); expect(x.map((q) => q.id)).not.toContain("unpaid"); expect(new Set(x.map((q) => q.id)).size).toBe(3); }
    expect(c).toEqual(a);
    expect(new Set(days).size).toBe(3);
    expect((await h.q(`select count(*)::int n from public.gacha_quest_defs`))[0].n).toBe(10);
  });
  it("日ごとに選び直される（複数日でばらける）", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await h.q(`delete from public.gacha_quest_days where day=$1`, [today]);
      seen.add((await quests(h.me)).map((x) => x.id).sort().join(","));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
  it("管理者だけが編集できる。内容・条件・枚数・有効を直せて、有効なものからだけ選ばれる", async () => {
    const body = { label: "お金を記録しよう", kind: "money", reward: 77, enabled: true };
    expect((await h.call(h.partner, "POST", "/api/gacha/admin/quests", body)).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/gacha/admin/quests", { ...body, kind: "bogus" })).status).toBe(400);
    const c = await h.call(h.me, "POST", "/api/gacha/admin/quests", body);
    expect(c.status).toBe(201);
    const all = (await h.call(h.me, "GET", "/api/gacha/admin/overview")).body.quests as any[];
    expect(all.length).toBe(11);
    // 一つ以外を無効にすると、有効な1つだけが選ばれる（3個に足りないときはあるだけ）
    for (const q of all) await h.call(h.me, "PATCH", `/api/gacha/admin/quests/${q.id}`, { label: q.label, kind: q.kind, reward: q.reward, enabled: q.id === c.body.id });
    await h.q(`delete from public.gacha_quest_days where day=$1`, [today]);
    const only = await quests(h.me);
    expect(only).toEqual([{ id: c.body.id, label: "お金を記録しよう", reward: 77, done: false, claimed: false }]);
    // 条件（お金の記録）を満たすと、その枚数で受け取れ、全部達成のボーナスも付く
    await h.q(`insert into public.gacha_wallets (user_id,tickets) values ($1,0) on conflict (user_id) do update set tickets=0`, [h.me.id]);
    const claim = () => h.call(h.me, "POST", "/api/gacha/quests/claim", { quest: c.body.id });
    expect((await claim()).status).toBe(409);
    expect((await h.call(h.me, "POST", "/api/gacha/quests/claim", { quest: "points" })).status).toBe(404);   // 今日の一覧にないもの
    // お金の記録（立て替え・ガソリン代などの新しい記録）も、条件を満たしたことになる
    await h.q(`insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, source, created_by) values ('ごはん', $1, $2, 2000, 1000, current_date, 'manual', $1)`, [h.me.id, h.partner.id]);
    expect((await claim()).status).toBe(200);
    expect((await h.call(h.me, "DELETE", `/api/gacha/admin/quests/${c.body.id}`, {})).status).toBe(200);
    expect((await h.call(h.me, "DELETE", `/api/gacha/admin/quests/${c.body.id}`, {})).status).toBe(404);
  });
  it("一覧を全部消しても、勝手には元に戻らない。0個の日は『全部達成』扱いにならない", async () => {
    for (const q of (await h.call(h.me, "GET", "/api/gacha/admin/overview")).body.quests as any[]) await h.call(h.me, "DELETE", `/api/gacha/admin/quests/${q.id}`, {});
    await h.q(`delete from public.gacha_quest_days where day=$1`, [today]);
    const st = (await h.call(h.me, "GET", "/api/gacha/home")).body;
    expect(st.quests).toEqual([]);
    expect(st.allClaimed).toBe(false);
  });
});

describe("新しいクエスト条件（なでる・ほしい登録・お着替え・コーデ・交換・未支払い）", () => {
  const KINDS = ["stroke", "wish", "dress", "outfit", "exchange", "unpaid"];
  const setDay = async () => {
    await h.q(`delete from public.gacha_quest_days where day=$1`, [today]);
    for (const [i, k] of KINDS.entries()) await h.q(`insert into public.gacha_quest_days (day,quest_id,label,kind,reward,sort_order) values ($1,$2,$2,$2,10,$3)`, [today, k, i]);
  };
  const done = async (u: any) => Object.fromEntries(((await h.call(u, "GET", "/api/gacha/home")).body.quests as any[]).map((q) => [q.id, q.done]));
  it("なでる：10回で達成。ほしい登録・お着替え・コーデ作成・交換成立で達成", async () => {
    await h.q(`delete from public.gacha_quest_claims where day=$1`, [today]);
    await h.q(`delete from public.gacha_stroke_days`); await h.q(`delete from public.wish_items`); await h.q(`delete from public.gacha_outfits`); await h.q(`delete from public.gacha_avatars`); await h.q(`delete from public.gacha_exchanges`);
    await setDay();
    expect(await done(h.me)).toMatchObject({ stroke: false, wish: false, dress: false, outfit: false, exchange: false });
    expect((await h.call(h.me, "POST", "/api/gacha/strokes", { strokes: 9 })).status).toBe(200);
    expect((await done(h.me)).stroke).toBe(false);
    expect((await h.call(h.me, "POST", "/api/gacha/strokes", { strokes: 1 })).status).toBe(200);
    expect((await h.call(h.me, "POST", "/api/gacha/strokes", { strokes: 0 })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/gacha/strokes", { strokes: 101 })).status).toBe(400);
    expect((await done(h.me)).stroke).toBe(true);
    expect((await done(h.partner)).stroke).toBe(false);          // 本人の分だけ
    await h.q(`insert into public.wish_items (owner_id, name) values ($1, 'ぬいぐるみ')`, [h.me.id]);
    expect((await done(h.me)).wish).toBe(true);
    expect((await done(h.partner)).wish).toBe(false);
    expect((await h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: { items: ["starter-eyes"] } })).status).toBe(200);
    expect((await done(h.me)).dress).toBe(true);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits", { name: "クエスト用", equipment: { items: ["starter-eyes"] } })).status).toBe(201);
    expect((await done(h.me)).outfit).toBe(true);
    await h.q(`insert into public.gacha_exchanges (from_user, to_user, status, resolved_at) values ($1,$2,'completed', now())`, [h.me.id, h.partner.id]);
    expect(await done(h.me)).toMatchObject({ exchange: true });
    expect((await done(h.partner)).exchange).toBe(true);          // 相手にも「交換した」になる
  });
  it("未支払いを払う：未支払いが無い人には出ない。ある人には出て、払うと達成", async () => {
    await setDay();
    await h.q(`delete from public.payments`); await h.q(`update public.debts set deleted_at = now(), deleted_by = created_by where deleted_at is null`);
    const ids = async (u: any) => ((await h.call(u, "GET", "/api/gacha/home")).body.quests as any[]).map((q) => q.id);
    expect(await ids(h.me)).not.toContain("unpaid");
    expect(await ids(h.partner)).not.toContain("unpaid");
    const debt = (await h.q(`insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, source, created_by) values ('ごはん', $1, $2, 2000, 1000, current_date, 'manual', $1) returning id`, [h.me.id, h.partner.id]))[0].id;
    expect(await ids(h.partner)).toContain("unpaid");
    expect(await ids(h.me)).not.toContain("unpaid");              // 貸している側には出ない
    expect((await done(h.partner)).unpaid).toBe(false);
    await h.q(`insert into public.payments (debt_id, amount, paid_on, created_by) values ($1, 1000, current_date, $2)`, [debt, h.partner.id]);
    expect(await ids(h.partner)).toContain("unpaid");             // 全部払った日も、達成として残る
    expect((await done(h.partner)).unpaid).toBe(true);
  });
  it("未支払いを払う：相殺で払っても達成になる（取り消された相殺は数えない）", async () => {
    await setDay();
    const debt = (await h.q(`insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, source, created_by) values ('おやつ', $1, $2, 1000, 500, current_date, 'manual', $1) returning id`, [h.partner.id, h.me.id]))[0].id;
    expect((await done(h.me)).unpaid).toBe(false);
    const back = (await h.q(`insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, source, created_by) values ('かえし', $1, $2, 1000, 500, current_date, 'manual', $1) returning id`, [h.me.id, h.partner.id]))[0].id;
    const off = (await h.q(
      `with o as (insert into public.offset_transactions (amount, executed_by) values (500, $1) returning id),
            a as (insert into public.offset_allocations (offset_id, debt_id, seq, amount) select o.id, v.d, v.s, 500 from o, (values ($2::uuid, 1), ($3::uuid, 2)) v(d, s) returning offset_id)
       select (select id from o) as id from a limit 1`, [h.me.id, debt, back]))[0].id;
    expect((await done(h.me)).unpaid).toBe(true);
    await h.q(
      `with r as (insert into public.offset_reversals (offset_id, amount, executed_by) values ($1, 500, $2) returning id)
       insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) select r.id, a.id, 500 from r, public.offset_allocations a where a.offset_id = $1`, [off, h.me.id]);
    expect((await done(h.me)).unpaid).toBe(false);
  });
});
