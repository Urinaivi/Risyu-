import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MOTION_DAYS, motionDaysValid, motionTier } from "@/lib/gacha/behavior";
import { DEFAULT_RATES, drawOne, type Item, type Rates } from "@/lib/gacha/engine";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

describe("天井の確率", () => {
  const items: Item[] = (["N", "R", "SR", "SSR", "SECRET"] as const).map((r) => ({ id: r, themeId: "t", name: r, category: "acc", rarity: r }));
  const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };
  it("初期値はSSR99％・SECRET1％。100回目は、その確率でSSR以上が出る", () => {
    expect(DEFAULT_RATES.pity).toMatchObject({ SSR: 99, SECRET: 1 });
    const st = { pityCount: 99, lastSlotOfTen: false };
    expect(drawOne(items, DEFAULT_RATES, seq(0.5, 0), st).pull.item.rarity).toBe("SSR");
    expect(drawOne(items, DEFAULT_RATES, seq(0.995, 0), st).pull.item.rarity).toBe("SECRET");
    expect(drawOne(items, DEFAULT_RATES, seq(0.995, 0), st).pull.guarantee).toBe("pity");
    const only: Rates = { ...DEFAULT_RATES, pity: { N: 0, R: 0, SR: 0, SSR: 0, SECRET: 100 } };
    expect(drawOne(items, only, seq(0.1, 0), st).pull.item.rarity).toBe("SECRET");
    expect(drawOne(items.filter((i) => i.rarity !== "SECRET"), DEFAULT_RATES, seq(0.995, 0), st).pull.item.rarity).toBe("SSR");   // SECRETの品が無ければSSR
  });
  it("管理画面で変えられる（合計100％のときだけ）。変えていなければ初期値", async () => {
    const A = (u: typeof h.me, m: string, body?: unknown) => h.call(u, m, "/api/gacha/admin/rates", body);
    const ov = (await h.call(h.me, "GET", "/api/gacha/admin/overview")).body;
    expect(ov.rates.pity).toMatchObject({ SSR: 99, SECRET: 1 });
    const bad = { ...ov.rates, pity: { N: 0, R: 0, SR: 0, SSR: 90, SECRET: 5 } };
    expect((await A(h.me, "PUT", bad)).status).toBe(400);
    const good = { ...ov.rates, pity: { N: 0, R: 0, SR: 0, SSR: 90, SECRET: 10 } };
    expect((await A(h.partner, "PUT", good)).status).toBe(403);
    expect((await A(h.me, "PUT", good)).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/admin/overview")).body.rates.pity).toMatchObject({ SSR: 90, SECRET: 10 });
  });
});

describe("連続ログインで増える動き", () => {
  it("初期値は今までどおり。日数を変えると段階が変わる", () => {
    const t = (n: number) => motionTier(n);
    expect([0, 1, 7, 8, 20, 21, 40, 41, 79, 80, 99, 100, 364, 365].map(t)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 6, 6, 7, 7, 8]);
    const d = { ...DEFAULT_MOTION_DAYS, gesture: 3, peek: 5, walk: 10 };
    expect([1, 2, 3, 5, 9, 10].map((n) => motionTier(n, d))).toEqual([1, 1, 2, 3, 3, 4]);
  });
  it("日数は、だんだん大きくなければ保存できない。管理者だけが変えられる", async () => {
    expect(motionDaysValid(DEFAULT_MOTION_DAYS)).toBe(true);
    expect(motionDaysValid({ ...DEFAULT_MOTION_DAYS, peek: 8 })).toBe(false);
    const g = await h.call(h.me, "GET", "/api/gacha/admin/motion");
    expect(g.body.days).toEqual(DEFAULT_MOTION_DAYS);
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/motion")).status).toBe(403);
    const days = { ...DEFAULT_MOTION_DAYS, gesture: 3, peek: 6, walk: 12 };
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/motion", days)).status).toBe(403);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/motion", { ...days, peek: 3 })).status).toBe(400);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/motion", days)).status).toBe(200);
    await h.q(`insert into public.gacha_login (user_id, last_date, streak, best) values ($1, (now() at time zone 'Asia/Tokyo')::date, 6, 6) on conflict (user_id) do update set last_date=excluded.last_date, streak=6, best=6`, [h.me.id]);
    expect((await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: { isMe: boolean }) => a.isMe).motion).toBe(3);
  });
});
