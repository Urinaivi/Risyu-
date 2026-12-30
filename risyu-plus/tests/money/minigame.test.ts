import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { CATCH, DEFAULT_CONFIG, MEMORY, TIMING, barPos, catchPlan, hitPoints, memorySeq, scoreCatch, scoreMemory, scoreTiming, ticketsForScore, timingPlan } from "@/lib/gacha/minigame";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const today = jstToday();
const wallet = async (id: string) => Number((await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [id]))[0].t);
const perfectCatch = (day: string, ms = 300) => catchPlan(day).map((r, i) => ({ i, cell: r.t, ms }));
const perfectMemory = (day: string) => { const s = memorySeq(day); const out: number[] = []; for (let l = 1; l <= MEMORY.MAX_LEVEL; l++) out.push(...s.slice(0, l)); return out; };
/** 帯の中心を通るミリ秒を探す（ぴったりの記録を作る） */
const perfectStops = (day: string) => timingPlan(day).map((r, i) => {
  for (let ms = TIMING.MIN_MS; ms < TIMING.MAX_MS; ms++) if (Math.abs(barPos(ms, r.period) - r.center) < 0.5) return { i, ms };
  throw new Error("no ms");
});

describe("ミニゲーム：決まりごと", () => {
  it("ほしキャッチ：同じ日は同じ並び。💣をさわると減点。ふつうでない記録は点にならない", () => {
    const d = "2026-12-22", plan = catchPlan(d);
    expect(catchPlan(d)).toEqual(plan);
    expect(catchPlan("2026-12-23")).not.toEqual(plan);
    expect(plan).toHaveLength(CATCH.ROUNDS);
    plan.forEach((r, i) => { expect(r.t).toBeLessThan(CATCH.CELLS); if (i) expect(r.t).not.toBe(plan[i - 1].t); if (r.d !== null) expect(r.d).not.toBe(r.t); });
    expect(plan.some((r) => r.d !== null)).toBe(true);
    expect(hitPoints(150)).toBeGreaterThan(hitPoints(700));
    const t = plan[0].t;
    expect(scoreCatch(d, [{ i: 0, cell: (t + 1) % CATCH.CELLS, ms: 300 }])).toBe(0);
    expect(scoreCatch(d, [{ i: 0, cell: t, ms: 50 }])).toBe(0);
    expect(scoreCatch(d, [{ i: 0, cell: t, ms: CATCH.SHOW_MS + 1 }])).toBe(0);
    expect(scoreCatch(d, [{ i: 0, cell: t, ms: 300 }, { i: 0, cell: t, ms: 300 }])).toBe(hitPoints(300));
    const k = plan.findIndex((r) => r.d !== null);
    expect(scoreCatch(d, [{ i: 1, cell: plan[1].t, ms: 300 }, { i: k, cell: plan[k].d!, ms: 300 }])).toBe(Math.max(0, hitPoints(300) - (k === 1 ? 0 : CATCH.DECOY_PENALTY)));
    expect(scoreCatch(d, [{ i: k, cell: plan[k].d!, ms: 300 }])).toBe(0);   // 0点より下にはならない
  });
  it("おぼえてタップ：順番どおりなら段階ごとに加点。まちがえたら、そこで終わり", () => {
    const d = "2026-12-22", s = memorySeq(d);
    expect(memorySeq(d)).toEqual(s);
    expect(scoreMemory(d, perfectMemory(d))).toBe(550);
    expect(scoreMemory(d, [s[0]])).toBe(10);
    expect(scoreMemory(d, [s[0], s[0] === 0 ? 1 : 0])).toBe(10);
    expect(scoreMemory(d, [(s[0] + 1) % MEMORY.CELLS, s[0]])).toBe(0);
    expect(scoreMemory(d, [...perfectMemory(d), 1, 2, 3])).toBe(550);
  });
  it("ぴったりストップ：ねらいの帯の中で止めたときだけ点。あとの段階ほど速く・せまい", () => {
    const d = "2026-12-22", plan = timingPlan(d);
    expect(plan[9].period).toBeLessThan(plan[0].period); expect(plan[9].half).toBeLessThan(plan[0].half);
    expect(scoreTiming(d, perfectStops(d))).toBeGreaterThan(200);
    const r = plan[0], far = (() => { for (let ms = 300; ms < 3000; ms++) if (Math.abs(barPos(ms, r.period) - r.center) > r.half + 5) return ms; return 300; })();
    expect(scoreTiming(d, [{ i: 0, ms: far }])).toBe(0);
    expect(scoreTiming(d, [{ i: 0, ms: 10 }])).toBe(0);
  });
  it("チケット枚数：点数ごと・最大枚数", () => {
    const c = DEFAULT_CONFIG.games.catch;
    expect(ticketsForScore(c, c.perTicket - 1)).toBe(0); expect(ticketsForScore(c, c.perTicket)).toBe(1); expect(ticketsForScore(c, 99999)).toBe(c.maxTickets);
  });
});

describe("ミニゲーム：API", () => {
  it("ゲームごとに1日3回まで。早すぎる提出は拒否。点数はサーバーで計算し、チケットが付く。二重提出は不可", async () => {
    const before = await wallet(h.me.id);
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "xxx" })).status).toBe(400);
    const s = await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "catch" });
    expect(s.status).toBe(201);
    expect(s.body.catch.targets).toEqual(catchPlan(today).map((r) => r.t));
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfectCatch(today) })).status).toBe(400);
    await h.q(`update public.gacha_minigame_plays set started_at = now() - interval '60 seconds' where id=$1`, [s.body.playId]);
    const f = await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfectCatch(today) });
    expect(f.status).toBe(200);
    const want = scoreCatch(today, perfectCatch(today));
    expect(want).toBeGreaterThan(perfectCatch(today).reduce((a, x) => a + hitPoints(x.ms), 0));   // コンボ分が上乗せされる
    expect(f.body).toMatchObject({ score: want, tickets: ticketsForScore(DEFAULT_CONFIG.games.catch, want), best: want, game: "catch", prevHigh: 0, newHigh: true });
    expect(await wallet(h.me.id)).toBe(before + f.body.tickets);
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfectCatch(today) })).status).toBe(409);
    expect((await h.call(h.partner, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: [] })).status).toBe(404);
    const s2 = await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "catch" });
    expect(s2.body.catch.targets).toEqual(catchPlan(today, 1).map((r) => r.t));   // 2回目は、ちがう並び
    expect(s2.body.catch.targets).not.toEqual(s.body.catch.targets);
    const s3 = await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "catch" });
    expect(s3.body.catch.targets).toEqual(catchPlan(today, 2).map((r) => r.t));
    // 2回目：点が低ければハイスコア更新ではない
    await h.q(`update public.gacha_minigame_plays set started_at = now() - interval '60 seconds' where id=$1`, [s2.body.playId]);
    const f2 = await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s2.body.playId, hits: [] });
    expect(f2.body).toMatchObject({ score: 0, prevHigh: want, newHigh: false });
    const g = (await h.call(h.me, "GET", "/api/gacha/minigame")).body.games.find((x: { key: string }) => x.key === "catch");
    expect(g.high).toBe(want);
    expect(g.partnerHigh).toBeNull();
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "catch" })).status).toBe(409);
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "memory" })).status).toBe(201);   // 別のゲームは、まだ遊べる
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", { game: "catch" }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame", undefined, { noCookie: true })).status).toBe(401);
  });
  it("おぼえてタップ・ぴったりストップも、記録からサーバーが点数を出す", async () => {
    const m = await h.call(h.partner, "POST", "/api/gacha/minigame/start", { game: "memory" });
    expect(m.body.memory.seq).toEqual(memorySeq(today));
    expect(memorySeq(today, 1)).not.toEqual(memorySeq(today, 0));
    await h.q(`update public.gacha_minigame_plays set started_at = now() - interval '60 seconds' where id=$1`, [m.body.playId]);
    const fm = await h.call(h.partner, "POST", "/api/gacha/minigame/finish", { playId: m.body.playId, taps: perfectMemory(today) });
    expect(fm.body).toMatchObject({ score: 550, game: "memory", tickets: ticketsForScore(DEFAULT_CONFIG.games.memory, 550) });
    const t = await h.call(h.partner, "POST", "/api/gacha/minigame/start", { game: "timing" });
    expect(t.body.timing.rounds).toHaveLength(TIMING.ROUNDS);
    await h.q(`update public.gacha_minigame_plays set started_at = now() - interval '60 seconds' where id=$1`, [t.body.playId]);
    const ft = await h.call(h.partner, "POST", "/api/gacha/minigame/finish", { playId: t.body.playId, stops: perfectStops(today) });
    expect(ft.body.score).toBe(scoreTiming(today, perfectStops(today)));
    const st = (await h.call(h.partner, "GET", "/api/gacha/minigame")).body;
    expect(st.games.map((g: { key: string }) => g.key)).toEqual(["catch", "memory", "timing"]);
    expect(st.best).toBe(550 + ft.body.score);   // 合計
  });
  it("管理者はチケット枚数・回数を変えられる（りなだけ）。変えると反映される", async () => {
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/minigame")).status).toBe(403);
    const g = await h.call(h.me, "GET", "/api/gacha/admin/minigame");
    expect(g.body.config).toMatchObject({ maxPlays: 3, winBonus: 30 });
    const cfg = { maxPlays: 5, winBonus: 50, games: { catch: { perTicket: 10, maxTickets: 20 }, memory: { perTicket: 60, maxTickets: 10 }, timing: { perTicket: 25, maxTickets: 10 } } };
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/minigame", cfg)).status).toBe(403);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/minigame", { ...cfg, maxPlays: 0 })).status).toBe(400);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/minigame", cfg)).status).toBe(200);
    const st = (await h.call(h.me, "GET", "/api/gacha/minigame")).body;
    expect(st.max).toBe(5); expect(st.winBonus).toBe(50);
    expect(st.games[0]).toMatchObject({ perTicket: 10, maxTickets: 20 });
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/minigame", { maxPlays: 3, winBonus: 30, games: DEFAULT_CONFIG.games })).status).toBe(200);
  });
  it("勝負：翌日以降、勝った人だけが勝ちボーナス（1回だけ）。同点はふたりとも", async () => {
    const day = addDays(today, -1);
    const ins = (uid: string, score: number) => h.q(`insert into public.gacha_minigame_plays (user_id, day, started_at, finished_at, score, tickets, game) values ($1,$2,now(),now(),$3,0,'catch')`, [uid, day, score]);
    await ins(h.me.id, 300); await ins(h.partner.id, 250);
    const m0 = await wallet(h.me.id), p0 = await wallet(h.partner.id);
    const a = (await h.call(h.me, "GET", "/api/gacha/minigame")).body;
    expect(a.settled).toBe(30);
    expect(a.results[0]).toMatchObject({ day, me: 300, partner: 250, outcome: "win" });
    expect(await wallet(h.me.id)).toBe(m0 + 30);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame")).body.settled).toBe(0);
    const b = (await h.call(h.partner, "GET", "/api/gacha/minigame")).body;
    expect(b.settled).toBe(0); expect(b.results[0].outcome).toBe("lose");
    expect(await wallet(h.partner.id)).toBe(p0);
    const d2 = addDays(today, -2);
    await h.q(`insert into public.gacha_minigame_plays (user_id, day, started_at, finished_at, score, tickets, game) values ($1,$3,now(),now(),200,0,'memory'),($2,$3,now(),now(),200,0,'timing')`, [h.me.id, h.partner.id, d2]);
    expect((await h.call(h.partner, "GET", "/api/gacha/minigame")).body.settled).toBe(30);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame")).body.settled).toBe(30);
  });
});
