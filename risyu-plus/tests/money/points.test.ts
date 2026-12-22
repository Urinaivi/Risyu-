/* eslint-disable @typescript-eslint/no-explicit-any */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { weekStartOf } from "@/lib/points";
import { withTx } from "@/server/db";
import { addLedger, adminSetClear, lockUser, setGoal } from "@/server/points/service";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
let ME: any;
beforeAll(async () => {
  h = await bootstrap();
  ME = { id: h.partner.id, nickname: "かれ", role: "member" }; // ポイカツの管理者
});
afterAll(async () => { await h.close(); });

const today = jstToday();
const home = (u: "me" | "partner") => h.call(h[u], "GET", "/api/points/home");
const clear = (u: "me" | "partner", cleared = true) => h.call(h[u], "POST", "/api/points/clear", { cleared });
const goal = (u: "me" | "partner", b: any) => h.call(h[u], "POST", "/api/points/goal", b);
const total = async (id: string) => Number((await h.q("select coalesce(sum(amount),0)::int s from public.points_ledger where user_id=$1", [id]))[0].s);

describe("週間目標", () => {
  it("未ログインは401。最初は目標なし・ポイント0で、週は月曜はじまりの7日", async () => {
    expect((await h.call(h.me, "GET", "/api/points/home", undefined, { noCookie: true })).status).toBe(401);
    const r = await home("me");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ today, weekStart: weekStartOf(today), goal: null, todayCleared: false, streak: 0, points: 0, nextAward: 100, isAdmin: false });
    expect(r.body.week).toHaveLength(7);
    expect(r.body.week.filter((d: any) => d.state === "today")).toHaveLength(1);
    expect(r.body.partner).toMatchObject({ nickname: "かれ", hasGoal: false, points: 0 });
    expect((await home("partner")).body.isAdmin).toBe(true); // ポイカツの管理者は しゅと（メンバー側）
  });
  it("目標がないとクリアできない", async () => {
    const r = await clear("me");
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("目標");
  });
  it("入力の検証：両方の上限が必要。0・負・小数・文字は不可", async () => {
    for (const b of [{}, { dailyLimit: null, weeklyLimit: null }, { dailyLimit: 0 }, { dailyLimit: -5 }, { weeklyLimit: 1.5 }, { dailyLimit: "abc" }, { dailyLimit: 1e12 }])
      expect((await goal("me", b)).status, JSON.stringify(b)).toBe(400);
    expect((await h.call(h.me, "POST", "/api/points/goal", { dailyLimit: 1000 }, { csrf: null })).status).toBe(403);
  });
  it("一度決めた週の目標は変えられない（API・DB どちらも）。来週になれば決められる", async () => {
    const r = await goal("me", { dailyLimit: 1000, weeklyLimit: 7000 });
    expect(r.status).toBe(201);
    expect(r.body.goal).toEqual({ dailyLimit: 1000, weeklyLimit: 7000 });
    const again = await goal("me", { dailyLimit: 500, weeklyLimit: 3000 });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toContain("週の途中");
    await expect(h.q("update public.points_weekly_goals set daily_limit = 1 where user_id = $1", [h.me.id])).rejects.toThrow();
    await expect(h.q("delete from public.points_weekly_goals where user_id = $1", [h.me.id])).rejects.toThrow();
    await expect(h.q("insert into public.points_weekly_goals (user_id, week_start, daily_limit) values ($1, '2026-12-09', 1)", [h.me.id])).rejects.toThrow(); // 水曜日は不可
    await setGoal(ME, { dailyLimit: 800, weeklyLimit: 5000 }, new Date(Date.now() + 7 * 86_400_000)); // 来週分
    expect((await home("me")).body.goal).toEqual({ dailyLimit: 1000, weeklyLimit: 7000 }); // 今週のまま
    await expect(h.q("update public.points_weekly_goals set daily_limit = 1")).rejects.toThrow();
  });
});

describe("クリアとポイント", () => {
  it("クリアで100ポイント。重ねて押しても増えない", async () => {
    const r = await clear("me");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ todayCleared: true, streak: 1, points: 100, nextAward: 0 });
    await clear("me"); await clear("me");
    expect(await total(h.me.id)).toBe(100);
    expect((await h.q("select count(*)::int c from public.points_ledger where user_id=$1", [h.me.id]))[0].c).toBe(1);
  });
  it("取り消すとポイントも引かれ、押し直すと戻る（二重には付かない）", async () => {
    const c = await clear("me", false);
    expect(c.body).toMatchObject({ todayCleared: false, points: 0, streak: 0 });
    expect((await clear("me", false)).body.points).toBe(0);
    const r = await clear("me", true);
    expect(r.body).toMatchObject({ todayCleared: true, points: 100 });
    expect((await h.q("select count(*)::int c from public.points_ledger where user_id=$1 and kind='earn'", [h.me.id]))[0].c).toBe(1); // 獲得は1日1回だけ
    const led = (await h.call(h.me, "GET", "/api/points/ledger")).body;
    expect(led.points).toBe(100);
    expect(led.items.map((i: any) => i.amount)).toEqual([100, -100, 100]);
    expect(led.items[0].balanceAfter).toBe(100);
    expect(led.items[1].balanceAfter).toBe(0);
    expect(led.items[2]).toMatchObject({ kind: "earn", balanceAfter: 100 });
  });
  it("同時に何度押しても、ポイントは1回分", async () => {
    await clear("me", false);
    await Promise.all([1, 2, 3, 4, 5].map(() => clear("me", true)));
    expect(await total(h.me.id)).toBe(100);
  });
  it("履歴はあとから書き換え・削除できず、獲得の二重登録もDBが止める", async () => {
    await expect(h.q("update public.points_ledger set amount = 99999")).rejects.toThrow();
    await expect(h.q("delete from public.points_ledger")).rejects.toThrow();
    await expect(h.q("insert into public.points_ledger (user_id, kind, amount, balance_after, for_date, note, created_by) values ($1,'earn',100,200,$2,'x',$1)", [h.me.id, today])).rejects.toThrow();
    await expect(h.q("insert into public.points_ledger (user_id, kind, amount, balance_after, note, created_by) values ($1,'earn',0,0,'x',$1)", [h.me.id])).rejects.toThrow();
  });
  it("残高を直接変える口はない（APIにも無い）", async () => {
    // ポイントを足したり決めたりするAPIは存在しない（あるのは 目標・クリア・履歴の閲覧・ホーム だけ）
    const dirs = readdirSync(join(process.cwd(), "src/app/api/points")).sort();
    expect(dirs).toEqual(["admin", "catalog", "clear", "goal", "home", "ledger", "notices", "proposals", "requests", "tickets", "week-clear"]); // 残高を直接動かすものは無い
    expect((await clear("partner")).status).toBe(409); // 目標なし
    expect(await total(h.partner.id)).toBe(0);
  });
});

describe("管理者によるクリア判定の修正と、連続日数の再計算", () => {
  it("昨日を足すと、今日が2日目(110)になり、差分だけが付く。取り消すと元に戻る", async () => {
    const yesterday = addDays(today, -1);
    await adminSetClear(ME, h.me.id, yesterday, true);
    expect(await total(h.me.id)).toBe(100 + 110);
    const r = (await home("me")).body;
    expect(r).toMatchObject({ streak: 2, points: 210 });
    const led = (await h.call(h.me, "GET", "/api/points/ledger")).body.items;
    expect(led[1]).toMatchObject({ kind: "earn", amount: 100, balanceAfter: 200 }); // 昨日分
    expect(led[0]).toMatchObject({ kind: "adjust", amount: 10, balanceAfter: 210 }); // 今日分は+10だけの差分
    await adminSetClear(ME, h.me.id, yesterday, false);
    expect(await total(h.me.id)).toBe(100);
    expect((await home("me")).body.streak).toBe(1);
    expect((await h.q("select amount, balance_after from public.points_ledger where user_id=$1 order by seq desc limit 2", [h.me.id])).map((x) => Number(x.balance_after))).toEqual([100, 110]);
  });
  it("同じ修正を何度しても二重にならない。連続は8日目以降も続く", async () => {
    for (let i = 1; i <= 9; i++) await adminSetClear(ME, h.partner.id, addDays(today, -i), true);
    await adminSetClear(ME, h.partner.id, addDays(today, -9), true);
    // 9日連続（昨日まで）：100,110,...,180 の合計
    expect(await total(h.partner.id)).toBe(100 + 110 + 120 + 130 + 140 + 150 + 160 + 170 + 180);
    const p = (await home("me")).body.partner;
    expect(p).toMatchObject({ streak: 9, todayCleared: false });
    // 途中の1日を抜くと、後ろの日は1からやり直し（5日前を抜く）
    await adminSetClear(ME, h.partner.id, addDays(today, -5), false);
    // 9,8,7,6日前=100,110,120,130 / 4,3,2,1日前=100,110,120,130
    expect(await total(h.partner.id)).toBe(460 + 460);
    // 抜いた日を戻すと、元の9日連続に戻る
    await adminSetClear(ME, h.partner.id, addDays(today, -5), true);
    expect(await total(h.partner.id)).toBe(1260);
  });
  it("残高が足りなくなる修正も、マイナス残高を許して通す（履歴は常に整合）", async () => {
    await withTx(async (tx) => { await lockUser(tx, h.partner.id); await addLedger(tx, { userId: h.partner.id, kind: "spend", amount: -1200, forDate: null, note: "テスト交換", by: h.partner.id }); });
    expect(await total(h.partner.id)).toBe(60);
    await adminSetClear(ME, h.partner.id, addDays(today, -9), false); // 9日前を外すと、2〜9日前が全部1つずつ下がる
    expect(await total(h.partner.id)).toBeLessThan(0);
    const last = (await h.q("select balance_after from public.points_ledger where user_id=$1 order by seq desc limit 1", [h.partner.id]))[0];
    expect(Number(last.balance_after)).toBe(await total(h.partner.id));
  });
  it("管理者以外は修正できない。未来・不正な日付・存在しないユーザーは拒否", async () => {
    await expect(adminSetClear({ id: h.me.id, nickname: "りな", role: "admin" }, h.me.id, addDays(today, -1), true)).rejects.toMatchObject({ status: 403 });
    await expect(adminSetClear(ME, h.me.id, addDays(today, 1), true)).rejects.toMatchObject({ status: 400 });
    await expect(adminSetClear(ME, h.me.id, "2026-02-30", true)).rejects.toMatchObject({ status: 400 });
    await expect(adminSetClear(ME, "00000000-0000-4000-8000-000000000000", today, true)).rejects.toMatchObject({ status: 404 });
  });
  it("ユーザー本人は、自分のAPIからは今日の分しか動かせない（過去日を指定する口が無い）", async () => {
    const r = await h.call(h.me, "POST", "/api/points/clear", { cleared: true, day: addDays(today, -3) });
    expect(r.status).toBe(200);
    expect((await h.q("select 1 from public.points_daily_clears where user_id=$1 and day=$2", [h.me.id, addDays(today, -3)]))).toHaveLength(0);
  });
});
