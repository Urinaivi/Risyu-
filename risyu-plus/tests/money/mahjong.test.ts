/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MJ } from "@/lib/gacha/mahjong";
import { apply, newGame, type St } from "@/server/gacha/mahjong";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });
const wallet = async (id: string) => Number((await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [id]))[0].t);
const act = (u: any, gameId: string, version: number, action: any) => h.call(u, "POST", "/api/gacha/mahjong/act", { gameId, version, action });
const get = async (u: any) => (await h.call(u, "GET", "/api/gacha/mahjong")).body;

describe("ふたり麻雀：エンジン", () => {
  it("配牌13枚ずつ、親はもう1枚ひく。山と王牌の数が合う", () => {
    const st = newGame(DEFAULT_MJ);
    expect(st.p[0].hand).toHaveLength(13); expect(st.p[1].hand).toHaveLength(13);
    expect(st.p[st.dealer].drawn).not.toBeNull(); expect(st.p[st.dealer === 0 ? 1 : 0].drawn).toBeNull();
    expect(st.dead).toHaveLength(14);
    expect(st.wall.length + 1 + st.dead.length + 26).toBe(108);
  });
  it("配牌の枚数・牌の数は設定で変わる", () => {
    const c = { ...DEFAULT_MJ, handSize: 7 as const, tiles: { ...DEFAULT_MJ.tiles, copies: 3, man: "none" as const }, deadWall: 6 };
    const st = newGame(c);
    expect(st.p[0].hand).toHaveLength(7);
    expect(st.wall.length + 1 + st.dead.length + 14).toBe(25 * 3);
  });
  it("反則：あいての番・持っていない牌・テンパイでないリーチ・役のないツモはエラー", () => {
    const st = newGame(DEFAULT_MJ);
    const other = st.dealer === 0 ? 1 : 0;
    expect(() => apply(st, other, { type: "discard", tile: st.p[other].hand[0] })).toThrow(/あいての番/);
    expect(() => apply(st, st.dealer, { type: "discard", tile: 999 })).toThrow(/持っていません/);
    expect(() => apply(st, st.dealer, { type: "tsumo" })).toThrow(/あがれません/);
    expect(() => apply(st, st.dealer, { type: "ron" })).toThrow();
  });
  it("最後まで打ちきると、流局で局が終わり、全局おわると勝敗がつく", () => {
    const st: St = newGame({ ...DEFAULT_MJ, hands: 1 });
    let guard = 0;
    while (st.phase !== "result" && guard++ < 500) {
      const s = st.turn, p = st.p[s];
      if (st.phase === "ron") { try { apply(st, s, { type: "ron" }); } catch { apply(st, s, { type: "pass" }); } continue; }
      try { apply(st, s, { type: "tsumo" }); } catch { apply(st, s, { type: "discard", tile: p.drawn! }); }
    }
    expect(st.phase).toBe("result"); expect(st.final).toBe(true);
    expect(["tie", 0, 1]).toContain(st.winner);
    expect(st.result!.kind).toMatch(/draw|tsumo|ron/);
  });
  it("ぜんぶの局を、ランダムに打ちつづけても、点の合計がずれない（リーチ棒の持ちこしをのぞく）", () => {
    for (let n = 0; n < 30; n++) {
      const st: St = newGame({ ...DEFAULT_MJ, hands: 4 });
      let g = 0;
      while (!(st.phase === "result" && st.final) && g++ < 3000) {
        if (st.phase === "result") { apply(st, 0, { type: "next" }); apply(st, 1, { type: "next" }); continue; }
        const s = st.turn;
        if (st.phase === "ron") { try { apply(st, s, { type: "ron" }); } catch { apply(st, s, { type: "pass" }); } continue; }
        try { apply(st, s, { type: "tsumo" }); } catch { apply(st, s, { type: "discard", tile: st.p[s].drawn! }); }
      }
      expect(st.final).toBe(true);
      expect(st.points[0] + st.points[1] + st.pot).toBe(DEFAULT_MJ.startPoints * 2);
    }
  });
});

describe("ふたり麻雀：API", () => {
  it("設定は管理者だけ。遊べない設定ははじく。ふたりが参加して対戦がはじまる", async () => {
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/mahjong", {})).status).toBe(403);
    const g = await h.call(h.me, "GET", "/api/gacha/admin/mahjong");
    expect(g.status).toBe(200); expect(g.body.config.handSize).toBe(13);
    const bad = await h.call(h.me, "PUT", "/api/gacha/admin/mahjong", { ...g.body.config, tiles: { ...g.body.config.tiles, copies: 1 } });
    expect(bad.status).toBe(400); expect(bad.body.error?.message ?? bad.body.message).toMatch(/牌が足りません/);
    const ok = await h.call(h.me, "PUT", "/api/gacha/admin/mahjong", { ...g.body.config, hands: 1, playTickets: 3, winTickets: 10, maxGames: 2 });
    expect(ok.status).toBe(200); expect(ok.body.config.hands).toBe(1);

    const a = await h.call(h.me, "POST", "/api/gacha/mahjong/join", {});
    expect(a.status).toBe(200); expect(a.body.game.status).toBe("waiting");
    expect((await get(h.partner)).game.status).toBe("waiting");        // あいてが待っているのが見える
    const b = await h.call(h.partner, "POST", "/api/gacha/mahjong/join", {});
    expect(b.body.game.status).toBe("playing");
    const mine = await get(h.me), theirs = await get(h.partner);
    expect(mine.game.id).toBe(theirs.game.id);
    expect(mine.game.myHand).toHaveLength(13);
    // 相手の手牌・山は送らない
    expect(JSON.stringify(mine.game)).not.toMatch(/"wall"|"dead"/);
    expect(mine.game.oppCount).toBe(13);
    expect(mine.game.myHand).not.toEqual(theirs.game.myHand);
  });
  it("あいての番の操作・古いversionの操作は拒否。最後まで打つとチケットが1回だけ付く", async () => {
    const mine = await get(h.me), theirs = await get(h.partner);
    const id = mine.game.id;
    const first = mine.game.turn === mine.game.me ? h.me : h.partner;
    const second = first === h.me ? h.partner : h.me;
    const v = mine.game.version;
    const sv = await get(second);
    expect((await act(second, id, v, { type: "discard", tile: sv.game.myHand[0] })).status).toBe(400);
    const fv = await get(first);
    expect((await act(first, id, v + 5, { type: "discard", tile: fv.game.myDrawn })).status).toBe(409);
    expect(theirs.game.id).toBe(id);

    const w0 = [await wallet(h.me.id), await wallet(h.partner.id)];
    let guard = 0;
    for (;;) {
      if (guard++ > 800) throw new Error("終わらない");
      const sa = await get(h.me), sb = await get(h.partner);
      const g = sa.game;
      if (g.status === "done") break;
      const actor = g.turn === g.me ? h.me : h.partner;
      const view = actor === h.me ? sa.game : sb.game;
      if (view.phase === "ron") {
        const r = view.canRon ? await act(actor, id, view.version, { type: "ron" }) : await act(actor, id, view.version, { type: "pass" });
        expect(r.status).toBe(200); continue;
      }
      if (view.canTsumo) { expect((await act(actor, id, view.version, { type: "tsumo" })).status).toBe(200); continue; }
      const r = await act(actor, id, view.version, { type: "discard", tile: view.myDrawn });
      expect(r.status).toBe(200);
    }
    const done = await get(h.me);
    expect(done.game.final).toBe(true);
    const tk = done.game.tickets as [number, number];
    const meSeat = done.game.me, winner = done.game.winner;
    const expectMe = 3 + (winner === meSeat ? 10 : 0), expectPartner = 3 + (winner === 1 - meSeat ? 10 : 0);
    expect(tk[meSeat]).toBe(expectMe); expect(tk[1 - meSeat]).toBe(expectPartner);
    expect(await wallet(h.me.id)).toBe(w0[0] + expectMe);
    expect(await wallet(h.partner.id)).toBe(w0[1] + expectPartner);
    // 終わった対戦への操作は拒否（二重付与なし）
    const fin = await act(h.me, id, done.game.version, { type: "next" });
    expect(fin.status).toBe(400);
    expect(await wallet(h.me.id)).toBe(w0[0] + expectMe);
    // 画面を閉じると、次の対戦ができる。1日の回数（2回）を超えたら遊べない
    expect((await act(h.me, id, 0, { type: "close" })).status).toBe(200);
    expect((await act(h.partner, id, 0, { type: "close" })).status).toBe(200);
    expect((await get(h.me)).game).toBeNull(); expect((await get(h.me)).left).toBe(1);
    expect((await get(h.me)).stats.plays).toBe(1);
  });
  it("待っている人は取りやめできる。1日の回数をこえると、はじめられない", async () => {
    const a = await h.call(h.me, "POST", "/api/gacha/mahjong/join", {});
    expect(a.body.game.status).toBe("waiting");
    const c = await act(h.me, a.body.game.id, 0, { type: "abandon" });
    expect(c.status).toBe(200);
    expect((await get(h.me)).game?.status).toBe("cancelled");
    await act(h.me, a.body.game.id, 0, { type: "close" });
    // 2回目をふたりで遊ぶ → 3回目は上限（maxGames=2）
    await h.call(h.me, "POST", "/api/gacha/mahjong/join", {});
    const p = await h.call(h.partner, "POST", "/api/gacha/mahjong/join", {});
    expect(p.body.game.status).toBe("playing");
    await h.q(`update public.mahjong_games set status='done', finished_at=now() where status='playing'`);
    await act(h.me, p.body.game.id, 0, { type: "close" }); await act(h.partner, p.body.game.id, 0, { type: "close" });
    const over = await h.call(h.me, "POST", "/api/gacha/mahjong/join", {});
    expect(over.status).toBe(400); expect(JSON.stringify(over.body)).toMatch(/回まで/);
  });
});
