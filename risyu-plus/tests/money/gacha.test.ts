/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { DEFAULT_RATES, drawMany, type Item, type Rarity } from "@/lib/gacha/engine";
import * as svc from "@/server/gacha/service";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); });
afterAll(async () => { await h.close(); });

const today = jstToday();
const setWallet = (id: string, tickets: number, pity = 0) =>
  h.q(`insert into public.gacha_wallets (user_id,tickets,pity) values ($1,$2,$3) on conflict (user_id) do update set tickets=$2, pity=$3`, [id, tickets, pity]);
const drawApi = (u: any, count: number, themeId = "fantasy", requestId = randomUUID()) => h.call(u, "POST", "/api/gacha/draw", { themeId, count, requestId });
const seqRng = (vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe("エンジン（純関数）", () => {
  const items: Item[] = (["N", "R", "SR", "SSR", "SECRET"] as Rarity[]).flatMap((r, i) => [0, 1].map((k) => ({ id: `${r}${k}`, themeId: "t", name: r, category: "acc" as const, rarity: r, i })));
  it("10連の最終枠はR以上、100回目はSSR確定、通常SSRではリセットしない", () => {
    for (let n = 0; n < 200; n++) {
      const r = drawMany(items, DEFAULT_RATES, Math.random, 10, 0);
      expect(["R", "SR", "SSR", "SECRET"]).toContain(r.pulls[9].item.rarity);
      expect(r.pulls[9].guarantee).toBe("rplus");
    }
    const p = drawMany(items, DEFAULT_RATES, Math.random, 10, 95);   // 96..105回目 → 5回目が100回目
    expect(p.pulls[4].item.rarity).toBe("SSR");
    expect(p.pulls[4].guarantee).toBe("pity");
    expect(p.pityCount).toBe(5);
    const ssrNormal = drawMany(items, DEFAULT_RATES, seqRng([0.9, 0]), 1, 10);   // 通常枠でSSR(0.9→...)ではなくとも、カウントは進むだけ
    expect(ssrNormal.pityCount).toBe(11);
    const last = drawMany(items, DEFAULT_RATES, Math.random, 10, 90);   // 100回目が10連の最終枠 → SSR確定が優先
    expect(last.pulls[9].guarantee).toBe("pity");
    expect(last.pulls[9].item.rarity).toBe("SSR");
    expect(last.pityCount).toBe(0);
  });
});

describe("ガチャを引く", () => {
  it("未ログイン401・CSRFなし403・不正な数は400", async () => {
    expect((await h.call(h.me, "POST", "/api/gacha/draw", { themeId: "fantasy", count: 1, requestId: randomUUID() }, { noCookie: true })).status).toBe(401);
    expect((await h.call(h.me, "POST", "/api/gacha/draw", { themeId: "fantasy", count: 1, requestId: randomUUID() }, { csrf: null })).status).toBe(403);
    await setWallet(h.me.id, 5000);
    expect((await drawApi(h.me, 5)).status).toBe(400);
    expect((await drawApi(h.me, 1, "fantasy", "bad" as never)).status).toBe(400);
  });
  it("1回100・10連900。足りないときは引けず、残高は変わらない", async () => {
    await setWallet(h.me.id, 1000);
    const a = await drawApi(h.me, 10);
    expect(a.status).toBe(200);
    expect(a.body.cost).toBe(900);
    expect(a.body.pulls).toHaveLength(10);
    const bal = a.body.balance;
    expect(bal).toBe(100);
    await setWallet(h.me.id, 99);
    const b = await drawApi(h.me, 1);
    expect(b.status).toBe(409);
    expect((await h.q(`select tickets from public.gacha_wallets where user_id=$1`, [h.me.id]))[0].tickets).toBe(99);
    await setWallet(h.me.id, 100);
    const c = await drawApi(h.me, 1);
    expect(c.body.cost).toBe(100);
  });
  it("再送しても二重消費・二重付与しない（同じ結果が返る）", async () => {
    await setWallet(h.partner.id, 1000);
    const id = randomUUID();
    const a = await drawApi(h.partner, 10, "fantasy", id);
    const b = await drawApi(h.partner, 10, "fantasy", id);
    expect(b.body).toEqual(a.body);
    const w = (await h.q(`select tickets, pity from public.gacha_wallets where user_id=$1`, [h.partner.id]))[0];
    expect(w.tickets).toBe(100);
    expect(w.pity).toBe(10);
    expect(Number((await h.q(`select sum(count)::int n from public.gacha_items where user_id=$1`, [h.partner.id]))[0].n)).toBe(10);
  });
  it("同時に2回送っても、残高ぶんしか引けない", async () => {
    await setWallet(h.partner.id, 100);
    const r = await Promise.all([drawApi(h.partner, 1), drawApi(h.partner, 1)]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  });
  it("ダブっても自動でチケットにならず、所持数だけが増える。残高と履歴の合計が一致する", async () => {
    await setWallet(h.me.id, 100000);
    for (let i = 0; i < 6; i++) expect((await drawApi(h.me, 10, "classical")).status).toBe(200);
    const w = (await h.q(`select tickets from public.gacha_wallets where user_id=$1`, [h.me.id]))[0].tickets;
    const last = (await h.q(`select balance_after from public.gacha_ledger where user_id=$1 order by seq desc limit 1`, [h.me.id]))[0].balance_after;
    expect(w).toBe(last);
    const dup = await h.q(`select count(*)::int n from public.gacha_items where user_id=$1 and count>1`, [h.me.id]);
    expect(dup[0].n).toBeGreaterThan(0);
    expect(Number((await h.q(`select count(*)::int n from public.gacha_ledger where reason='duplicate' and user_id=$1`, [h.me.id]))[0].n)).toBe(0);
  });
  it("天井：99回のとき次はSSR確定でカウントが0に戻る。通常のSSRでは戻らない。無料枠は無い", async () => {
    await setWallet(h.me.id, 5000, 99);
    const a = await drawApi(h.me, 1, "fantasy");
    expect(a.body.pulls[0].rarity).toBe("SSR");
    expect(a.body.pulls[0].guarantee).toBe("pity");
    expect(a.body.pity).toBe(0);
    await setWallet(h.me.id, 5000, 95);
    const b = await drawApi(h.me, 10, "fantasy");   // 5回目が100回目
    expect(b.body.pulls[4].guarantee).toBe("pity");
    expect(b.body.pity).toBe(5);
    expect(b.body.pulls[9].rarity).not.toBe("N");
  });
  it("終了・未公開のテーマは引けない。履歴は直近100件だけ", async () => {
    await h.q(`update public.gacha_themes set ends_at = now() - interval '1 hour', starts_at = now() - interval '2 days' where id='winter'`);
    expect((await drawApi(h.me, 1, "winter")).status).toBe(409);
    expect((await drawApi(h.me, 1, "nothing")).status).toBe(409);
    await setWallet(h.me.id, 1_000_000);
    for (let i = 0; i < 12; i++) await drawApi(h.me, 10, "fantasy");
    const hist = await h.call(h.me, "GET", "/api/gacha/history");
    expect(hist.body.history).toHaveLength(100);
    expect(Number((await h.q(`select count(*)::int n from public.gacha_draw_history where user_id=$1`, [h.me.id]))[0].n)).toBe(100);
  });
  it("履歴は本人のぶんだけ見える", async () => {
    const a = await h.call(h.partner, "GET", "/api/gacha/history");
    const mine = await h.q(`select count(*)::int n from public.gacha_draw_history where user_id=$1`, [h.partner.id]);
    expect(a.body.history).toHaveLength(Math.min(100, mine[0].n));
  });
  it("終了テーマもホームの一覧に残り、終了扱いになる。確率が100%でない設定は無視される", async () => {
    const home = await h.call(h.me, "GET", "/api/gacha/home");
    const w = home.body.themes.find((t: any) => t.id === "winter");
    expect(w).toMatchObject({ ended: true, open: false });
    await h.q(`update public.gacha_rates set percent = 1 where slot='normal' and rarity='N'`);
    expect(await svc.getRates()).toEqual(DEFAULT_RATES);
  });
  it("チケット履歴は書き換え・削除できない", async () => {
    await expect(h.q(`update public.gacha_ledger set delta = 1`)).rejects.toThrow();
    await expect(h.q(`delete from public.gacha_ledger`)).rejects.toThrow();
    await expect(h.q(`update public.gacha_wallets set tickets = -1`)).rejects.toThrow();
  });
});

describe("ログインボーナス", () => {
  const day = (n: number) => new Date(`${addDays(today, n)}T12:00:00+09:00`);
  it("1日1回だけ付与され、連続で増え、途切れると1日目に戻る。節目のボーナスはなく、上限なしで増え続ける", async () => {
    await setWallet(h.partner.id, 0);
    await h.q(`delete from public.gacha_ledger where false`);
    const id = h.partner.id;
    const r1 = await svc.claimLogin(id, day(10));
    expect(r1).toMatchObject({ granted: true, streak: 1, tickets: 50, bonus: 0 });
    expect((await svc.claimLogin(id, day(10))).granted).toBe(false);
    const r2 = await svc.claimLogin(id, day(11));
    expect(r2).toMatchObject({ streak: 2, tickets: 55 });
    const r3 = await svc.claimLogin(id, day(12));
    expect(r3).toMatchObject({ streak: 3, tickets: 60, bonus: 0, milestone: 0 });
    const r4 = await svc.claimLogin(id, day(14));   // 1日空いた
    expect(r4).toMatchObject({ streak: 1, tickets: 50 });
    expect(r4.best).toBe(3);
    const bal = (await h.q(`select tickets from public.gacha_wallets where user_id=$1`, [id]))[0].tickets;
    expect(bal).toBe(50 + 55 + 60 + 50);
    await h.q(`update public.gacha_login set streak=40, best=40, last_date=$2 where user_id=$1`, [id, addDays(today, 14)]);
    expect(await svc.claimLogin(id, day(15))).toMatchObject({ streak: 41, tickets: 50 + 5 * 40 });   // 上限なしで増え続ける
    await h.q(`update public.gacha_login set streak=1, best=3 where user_id=$1`, [id]);
  });
  it("同時に2回受け取っても1回ぶんだけ。人ごとに別管理", async () => {
    const d = day(30);
    const [a, b] = await Promise.all([svc.claimLogin(h.me.id, d), svc.claimLogin(h.me.id, d)]);
    expect([a.granted, b.granted].sort()).toEqual([false, true]);
    expect((await h.q(`select count(*)::int n from public.gacha_ledger where user_id=$1 and ref=$2`, [h.me.id, `login:${addDays(today, 30)}`]))[0].n).toBe(1);
    expect((await h.q(`select streak from public.gacha_login where user_id=$1`, [h.partner.id]))[0].streak).toBe(1);
  });
  it("APIでも受け取れる（今日は1回）", async () => {
    const a = await h.call(h.partner, "POST", "/api/gacha/login", {});
    const b = await h.call(h.partner, "POST", "/api/gacha/login", {});
    expect(a.status).toBe(200);
    expect(b.body.granted).toBe(false);
  });
});

describe("デイリークエスト", () => {
  it("クリアしていなければ受け取れず、クリア後に1回だけ。全部で追加ボーナス", async () => {
    await setWallet(h.partner.id, 0);
    // 今日のクエストを、この3つに決めておく（ランダム選択は別のテストで確かめる）
    await h.q(`delete from public.gacha_quest_days where day=$1`, [today]);
    for (const [i, k] of ["points", "draw", "write"].entries())
      await h.q(`insert into public.gacha_quest_days (day, quest_id, label, kind, reward, sort_order) values ($1,$2,$2,$2,30,$3)`, [today, k, i]);
    const claim = (q: string) => h.call(h.partner, "POST", "/api/gacha/quests/claim", { quest: q });
    expect((await claim("points")).status).toBe(409);
    await h.q(`insert into public.points_daily_clears (user_id, day, cleared, updated_by) values ($1,$2,true,$1) on conflict do nothing`, [h.partner.id, today]);
    expect((await claim("points")).body).toMatchObject({ reward: 30, allBonus: 0 });
    expect((await claim("points")).status).toBe(409);
    await drawApi(h.partner, 1); // お金が足りないので失敗してもよい
    await setWallet(h.partner.id, 130);
    expect((await drawApi(h.partner, 1)).status).toBe(200);
    expect((await claim("draw")).status).toBe(200);
    expect((await claim("write")).status).toBe(409);
    await h.call(h.partner, "POST", "/api/memos", { date: today, body: "きょうのメモ" });
    const last = await claim("write");
    expect(last.body.allBonus).toBe(60);
    const st = (await h.call(h.partner, "GET", "/api/gacha/home")).body;
    expect(st.allClaimed).toBe(true);
    expect(st.quests.every((q: any) => q.claimed)).toBe(true);
  });
});

describe("管理（りなだけ）", () => {
  it("設定の取得・更新・チケット調整は管理者だけ", async () => {
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/settings")).status).toBe(403);
    const cur = (await h.call(h.me, "GET", "/api/gacha/admin/settings")).body.settings;
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/settings", cur)).status).toBe(403);
    const put = await h.call(h.me, "PUT", "/api/gacha/admin/settings", { ...cur, loginBase: 80 });
    expect(put.body.settings).toMatchObject({ loginBase: 80 });
    expect(put.body.settings.milestones).toBeUndefined();
    expect((await h.call(h.partner, "POST", "/api/gacha/admin/grant", { delta: 10 })).status).toBe(403);
    await setWallet(h.me.id, 0);
    expect((await h.call(h.me, "POST", "/api/gacha/admin/grant", { delta: 500 })).body.balance).toBe(500);
    expect((await h.call(h.me, "POST", "/api/gacha/admin/grant", { delta: -600 })).status).toBe(409);
  });
});
