import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { CELLS, ROUNDS, SHOW_MS, hitPoints, scoreOf, targetsFor, ticketsForScore } from "@/lib/gacha/minigame";
import * as mg from "@/server/gacha/minigame";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const today = jstToday();
const perfect = (day: string, ms = 300) => targetsFor(day).map((cell, i) => ({ i, cell, ms }));
const wallet = async (id: string) => Number((await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [id]))[0].t);

describe("ほしキャッチ：決まりごと", () => {
  it("同じ日は同じ並び。同じマスは続かない。点数は速いほど高い", () => {
    expect(targetsFor("2026-12-22")).toEqual(targetsFor("2026-12-22"));
    expect(targetsFor("2026-12-22")).not.toEqual(targetsFor("2026-12-23"));
    const t = targetsFor("2026-12-22");
    expect(t).toHaveLength(ROUNDS);
    t.forEach((c, i) => { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThan(CELLS); if (i) expect(c).not.toBe(t[i - 1]); });
    expect(hitPoints(150)).toBeGreaterThan(hitPoints(1000));
    expect(ticketsForScore(39)).toBe(0); expect(ticketsForScore(40)).toBe(1); expect(ticketsForScore(9999)).toBe(10);
  });
  it("ふつうでない記録は点にならない（別のマス・速すぎ・遅すぎ・重複）", () => {
    const d = "2026-12-22", t = targetsFor(d);
    expect(scoreOf(d, [{ i: 0, cell: (t[0] + 1) % CELLS, ms: 300 }])).toBe(0);
    expect(scoreOf(d, [{ i: 0, cell: t[0], ms: 50 }])).toBe(0);
    expect(scoreOf(d, [{ i: 0, cell: t[0], ms: SHOW_MS + 1 }])).toBe(0);
    expect(scoreOf(d, [{ i: 0, cell: t[0], ms: 300 }, { i: 0, cell: t[0], ms: 300 }])).toBe(hitPoints(300));
  });
});

describe("ほしキャッチ：API", () => {
  it("1日3回まで。早すぎる提出は拒否。点数はサーバーで計算し、チケットが付く。二重提出は不可", async () => {
    const before = await wallet(h.me.id);
    const s = await h.call(h.me, "POST", "/api/gacha/minigame/start", {});
    expect(s.status).toBe(201);
    expect(s.body.targets).toEqual(targetsFor(today));
    // すぐ提出：まだゲームが終わっていないので拒否
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfect(today) })).status).toBe(400);
    // 開始時刻を過去にして、終わったことにする
    await h.q(`update public.gacha_minigame_plays set started_at = now() - interval '40 seconds' where id=$1`, [s.body.playId]);
    const f = await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfect(today) });
    expect(f.status).toBe(200);
    const want = perfect(today).reduce((a, x) => a + hitPoints(x.ms), 0);
    expect(f.body).toMatchObject({ score: want, tickets: ticketsForScore(want), best: want });
    expect(await wallet(h.me.id)).toBe(before + ticketsForScore(want));
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: perfect(today) })).status).toBe(409);
    // 他人のゲームは提出できない
    const o = await h.call(h.partner, "POST", "/api/gacha/minigame/finish", { playId: s.body.playId, hits: [] });
    expect(o.status).toBe(404);
    await h.call(h.me, "POST", "/api/gacha/minigame/start", {});
    await h.call(h.me, "POST", "/api/gacha/minigame/start", {});
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", {})).status).toBe(409);
    expect((await h.call(h.me, "POST", "/api/gacha/minigame/start", {}, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame", undefined, { noCookie: true })).status).toBe(401);
  });
  it("勝負：翌日以降、勝った人だけが30枚（1回だけ）。同点はふたりとも", async () => {
    const day = addDays(today, -1);
    const ins = (uid: string, score: number) => h.q(`insert into public.gacha_minigame_plays (user_id, day, started_at, finished_at, score, tickets) values ($1,$2,now(),now(),$3,0)`, [uid, day, score]);
    await ins(h.me.id, 300); await ins(h.partner.id, 250);
    const m0 = await wallet(h.me.id), p0 = await wallet(h.partner.id);
    const a = (await h.call(h.me, "GET", "/api/gacha/minigame")).body;
    expect(a.settled).toBe(30);
    expect(a.results[0]).toMatchObject({ day, me: 300, partner: 250, outcome: "win" });
    expect(a.wins.me).toBe(1);
    expect(await wallet(h.me.id)).toBe(m0 + 30);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame")).body.settled).toBe(0);   // 2回目は付かない
    const b = (await h.call(h.partner, "GET", "/api/gacha/minigame")).body;
    expect(b.settled).toBe(0);
    expect(b.results[0].outcome).toBe("lose");
    expect(await wallet(h.partner.id)).toBe(p0);
    // 同点
    const d2 = addDays(today, -2);
    await h.q(`insert into public.gacha_minigame_plays (user_id, day, started_at, finished_at, score, tickets) values ($1,$3,now(),now(),200,0),($2,$3,now(),now(),200,0)`, [h.me.id, h.partner.id, d2]);
    expect((await h.call(h.partner, "GET", "/api/gacha/minigame")).body.settled).toBe(30);
    expect((await h.call(h.me, "GET", "/api/gacha/minigame")).body.settled).toBe(30);
    void mg;
  });
});
