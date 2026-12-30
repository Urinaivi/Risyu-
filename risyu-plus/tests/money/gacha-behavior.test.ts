/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { StrokeCounter, allowedActions, canPeek, canRoam, isNight, motionTier, nextDelayMs, pickAction, screenOf } from "@/lib/gacha/behavior";
import * as svc from "@/server/gacha/service";
import { bootstrap, type Harness } from "./harness";

describe("アバターの行動のきまり（純関数）", () => {
  it("連続日数 → 段階の境目", () => {
    const t = (n: number) => motionTier(n);
    expect([t(0), t(1), t(7), t(8), t(20), t(21), t(40), t(41), t(60), t(61), t(79), t(80), t(99), t(100), t(364), t(365)]).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4, 6, 6, 7, 7, 8]);
  });
  it("段階が低いうちは、できることが少ない。歩くのは段階4から", () => {
    expect(allowedActions(0, "home", 12)).toEqual([]);
    const names = (t: number, h = 12) => allowedActions(t, "money", h).map((a) => a.action);
    expect(names(1)).toEqual(["sway"]);
    expect(names(2)).toContain("coins");
    expect(names(2)).not.toContain("walk");
    expect(names(3)).not.toContain("walk");
    expect(names(4)).toContain("walk");
    expect(names(6)).toContain("twirl");
    expect(names(7)).toContain("dance");
    expect(canRoam(3)).toBe(false); expect(canRoam(4)).toBe(true);
    expect(canPeek(2)).toBe(false); expect(canPeek(3)).toBe(true);
  });
  it("睡眠は夜（22時〜7時）だけ", () => {
    for (let hr = 0; hr < 24; hr++) {
      const has = allowedActions(5, "home", hr).some((a) => a.action === "sleep");
      expect(has).toBe(hr >= 22 || hr < 7);
      expect(isNight(hr)).toBe(has);
    }
  });
  it("次の行動までは30秒〜3分。選ぶ行動は許された中から", () => {
    expect(nextDelayMs(() => 0)).toBe(30_000);
    expect(nextDelayMs(() => 0.999999)).toBeLessThanOrEqual(180_000);
    for (let i = 0; i < 300; i++) {
      const a = pickAction(3, "wishes", 12, Math.random)!;
      expect(allowedActions(3, "wishes", 12).map((x) => x.action)).toContain(a);
    }
    expect(pickAction(0, "home", 12, Math.random)).toBeNull();
  });
  it("画面ごとの判定", () => {
    expect([screenOf("/money/cards"), screenOf("/calendar"), screenOf("/wishes"), screenOf("/home"), screenOf("/mypage")]).toEqual(["money", "calendar", "wishes", "home", "other"]);
  });
  it("撫でる：向きが変わるたびに数える。動かしただけでは数えない", () => {
    const c = new StrokeCounter(20);
    let n = 0;
    c.move(0);
    for (let x = 5; x <= 60; x += 5) n += c.move(x);       // 右へ60 → 3回
    expect(n).toBe(3);
    n = 0;
    for (let x = 55; x >= 0; x -= 5) n += c.move(x);       // 左へ60 → 向き変更後に3回弱
    expect(n).toBeGreaterThanOrEqual(2);
    const d = new StrokeCounter(20);
    d.move(0); expect([d.move(3), d.move(5), d.move(4)].reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe("救済（100回撫でると連続日数がもどる）", () => {
  let h: Harness;
  beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); });
  afterAll(async () => { await h.close(); });
  const today = jstToday();
  const day = (n: number) => new Date(`${addDays(today, n)}T03:00:00+09:00`);
  const stroke = (u: any, n: number) => h.call(u, "POST", "/api/gacha/rescue", { strokes: n });

  it("途切れていなければ使えない", async () => {
    await svc.claimLogin(h.me.id, day(-20));
    const r = await stroke(h.me, 10);
    expect(r.status).toBe(409);
  });
  it("途切れた日から3日以内の最初のログインで有効になり、100回でprev+今の日数にもどる", async () => {
    // -19 〜 -15 の5日連続 → -14,-13 を休み、-12 に戻る
    for (let i = -19; i <= -15; i++) await svc.claimLogin(h.me.id, day(i));
    const back = await svc.claimLogin(h.me.id, day(-12));
    expect(back.streak).toBe(1);
    expect(await svc.rescueStatus(h.q ? { query: (s: string, p?: any[]) => h.q(s, p) } as any : (null as any), h.me.id, day(-12))).toEqual({ strokes: 0, target: 100 });
    const a = await svc.addRescueStrokes(h.me.id, 60, day(-12));
    expect(a).toMatchObject({ strokes: 60, restored: false });
    const b = await svc.addRescueStrokes(h.me.id, 60, day(-12));      // 1日100回まで → 40だけ増える
    expect(b).toMatchObject({ strokes: 100, restored: true, streak: 7 });
    expect((await h.q(`select streak from public.gacha_login where user_id=$1`, [h.me.id]))[0].streak).toBe(7);
    await expect(svc.addRescueStrokes(h.me.id, 5, day(-12))).rejects.toThrow();   // 二重には使えない
  });
  it("1日100回までで、100回そろえば使える", async () => {
    const u = h.partner.id;
    for (let i = -30; i <= -26; i++) await svc.claimLogin(u, day(i));
    await svc.claimLogin(u, day(-23));
    expect(await svc.addRescueStrokes(u, 100, day(-23))).toMatchObject({ strokes: 100, restored: true });
  });
  it("期限（途切れた日から3日）を過ぎたログインでは、有効にならない", async () => {
    const u = h.partner.id;
    await svc.claimLogin(u, day(-10)); await svc.claimLogin(u, day(-9));
    await svc.claimLogin(u, day(-3));    // -8 が途切れ日 → -5 までのはずが -3 は期限外
    await expect(svc.addRescueStrokes(u, 10, day(-3))).rejects.toThrow();
  });
  it("回数は1〜100のAPI入力だけ。相手の分には触れられない", async () => {
    expect((await stroke(h.me, 0)).status).toBe(400);
    expect((await stroke(h.me, 101)).status).toBe(400);
    expect((await stroke(h.me, 1.5)).status).toBe(400);
  });
  it("動きの段階と救済は、本人の分だけ返る。相手には出ない", async () => {
    const me = await h.call(h.me, "GET", "/api/gacha/avatars");
    const mine = me.body.avatars.find((a: any) => a.isMe);
    const theirs = me.body.avatars.find((a: any) => !a.isMe);
    expect(typeof mine.motion).toBe("number");
    expect(theirs.motion).toBeUndefined();
    expect(theirs.rescue).toBeUndefined();
    const other = await h.call(h.partner, "GET", "/api/gacha/avatars");
    expect(other.body.avatars.find((a: any) => !a.isMe).motion).toBeUndefined();
    expect(JSON.stringify(other.body)).not.toContain("rescue\":{");
  });
});
