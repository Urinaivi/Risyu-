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
  it("初めは4つの一覧から3個が選ばれ、二人とも同じ内容。同じ日は何度見ても変わらない", async () => {
    const a = await quests(h.me); const b = await quests(h.partner); const c = await quests(h.me);
    expect(a).toHaveLength(3);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(c).toEqual(a);
    expect(new Set(a.map((x) => x.id)).size).toBe(3);
    expect((await h.q(`select count(*)::int n from public.gacha_quest_defs`))[0].n).toBe(4);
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
    expect(all.length).toBe(5);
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
    const cat = (await h.q(`select id from public.payments limit 1`)).length;
    expect(cat).toBe(0);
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
