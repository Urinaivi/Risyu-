import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { weekStartOf } from "@/lib/points";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const last = addDays(weekStartOf(jstToday()), -7);
const wk = (u: "me" | "partner", cleared = true, weekStart = last) => h.call(h[u], "POST", "/api/points/week-clear", { weekStart, cleared });
const total = async (id: string) => Number((await h.q("select coalesce(sum(amount),0)::int s from public.points_ledger where user_id=$1", [id]))[0].s);

describe("1週間の目標：必須とクリア確認", () => {
  it("1日と1週間の両方が必須", async () => {
    for (const b of [{ dailyLimit: 1000 }, { weeklyLimit: 7000 }, { dailyLimit: 1000, weeklyLimit: null }])
      expect((await h.call(h.me, "POST", "/api/points/goal", b)).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/points/goal", { dailyLimit: 1000, weeklyLimit: 7000 })).status).toBe(201);
  });
  it("目標のなかった週・今週・遠い過去は確認できない", async () => {
    expect((await wk("me")).status).toBe(400);
    expect((await wk("me", true, weekStartOf(jstToday()))).status).toBe(400);
  });
  it("終わった週をクリア→100ポイント。二重には付かず、取り消すと戻る。再度クリアで同額", async () => {
    await h.q("insert into public.points_weekly_goals (user_id, week_start, daily_limit, weekly_limit) values ($1,$2,1000,7000)", [h.me.id, last]);
    const before = await total(h.me.id);
    const home = (await h.call(h.me, "GET", "/api/points/home")).body;
    expect(home.weekBonus).toBe(100);
    expect(home.weekChecks).toEqual([expect.objectContaining({ weekStart: last, cleared: null })]);
    expect((await wk("me")).status).toBe(200);
    expect(await total(h.me.id)).toBe(before + 100);
    expect((await wk("me")).status).toBe(200);
    expect(await total(h.me.id)).toBe(before + 100);
    expect((await wk("me", false)).status).toBe(200);
    expect(await total(h.me.id)).toBe(before);
    expect((await wk("me")).status).toBe(200);
    expect(await total(h.me.id)).toBe(before + 100);
    expect((await h.call(h.me, "POST", "/api/points/week-clear", { weekStart: last, cleared: true }, { csrf: null })).status).toBe(403);
  });
  it("管理者（かれ）だけが付与ポイントを変えられる。付いた分は変わらず、次から新しい金額", async () => {
    expect((await h.call(h.me, "PUT", "/api/points/admin/week-bonus", { points: 300 })).status).toBe(403);
    expect((await h.call(h.partner, "PUT", "/api/points/admin/week-bonus", { points: -1 })).status).toBe(400);
    expect((await h.call(h.partner, "PUT", "/api/points/admin/week-bonus", { points: 300 })).status).toBe(200);
    expect((await h.call(h.partner, "GET", "/api/points/admin/week-bonus")).body.weekBonus).toBe(300);
    const before = await total(h.me.id);
    expect((await wk("me", false)).status).toBe(200);
    expect(await total(h.me.id)).toBe(before - 100);   // 付いていた100だけ戻る
    expect((await wk("me")).status).toBe(200);
    expect(await total(h.me.id)).toBe(before + 300 - 100);   // 取り消したあとの再クリアは、いまの金額
  });
});
