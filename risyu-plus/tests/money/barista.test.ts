import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { CATALOG, DEFAULT_BARISTA_CFG, EXT_FOR_BASE, artPath, artScore, computeTaste, gaugePrecision, rankOf, resample, salaryOf, unlockedAt, validateDrink, type Drink } from "@/lib/gacha/barista";
import { CUSTOMERS, MOODS, answerOf, evaluate, questionsFor, targetOf } from "@/server/gacha/barista-content";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });
const today = jstToday();
const D: Drink = { base: "drip", bean: "colombia", grind: "medium", ext: "paper", milk: "none", syrup: "none", topping: "none", art: "none", sugar: 0, extractPos: 50, milkPos: 50, temp: 80 };
const wallet = async (id: string) => Number((await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [id]))[0].t);

describe("バリスタ：ルール（共通ロジック）", () => {
  it("味は0〜100におさまり、抽出ゲージ・ミルク量で変わる", () => {
    const t = computeTaste(D);
    for (const v of Object.values(t)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
    expect(computeTaste({ ...D, extractPos: 90 }).bitter).toBeGreaterThan(t.bitter);
    expect(computeTaste({ ...D, extractPos: 10 }).acid).toBeGreaterThan(t.acid);
    expect(computeTaste({ ...D, milk: "whole" }).milk).toBeGreaterThan(40);
    expect(computeTaste({ ...D, milk: "whole", milkPos: 100 }).milk).toBeGreaterThan(computeTaste({ ...D, milk: "whole", milkPos: 0 }).milk);
    expect(computeTaste({ ...D, sugar: 2 }).sweet).toBe(t.sweet + 16);
  });
  it("未解放の材料・合わない組み合わせ・ミルクなしのアートは使えない", () => {
    expect(validateDrink(D, 1)).toBeNull();
    expect(validateDrink({ ...D, bean: "geisha" }, 1)).toMatch(/まだ使えません/);
    expect(validateDrink({ ...D, bean: "geisha" }, 10)).toBeNull();
    expect(validateDrink({ ...D, ext: "machine" }, 10)).toMatch(/抽出方法/);
    expect(validateDrink({ ...D, art: "heart" }, 10)).toMatch(/ミルク/);
    expect(validateDrink({ ...D, temp: 20 }, 10)).toMatch(/温度/);
    expect(validateDrink({ ...D, base: "cold", ext: "colddrip", temp: 20 }, 3)).toBeNull();
    expect(validateDrink({ ...D, extractPos: 120 }, 10)).toMatch(/ゲージ/);
  });
  it("ランクは全10段階。経験値でランクが上がり、ランクごとに材料が解放される", () => {
    const e = DEFAULT_BARISTA_CFG.expAt;
    expect(e).toHaveLength(10); expect(rankOf(0, e)).toBe(1); expect(rankOf(69, e)).toBe(1); expect(rankOf(70, e)).toBe(2); expect(rankOf(99999, e)).toBe(10);
    const d = e.slice(1).map((x, i) => x - e[i]);
    expect(d[d.length - 1]).toBeGreaterThan(d[0] * 5);   // 終盤ほど、必要な経験値が増える
    expect(salaryOf(DEFAULT_BARISTA_CFG, 1, "D")).toBe(2); expect(salaryOf(DEFAULT_BARISTA_CFG, 10, "S")).toBe(12);
    const all = Object.values(CATALOG).flat();
    expect(all.filter((x) => x.rank === 1).length).toBeGreaterThan(8);
    expect(unlockedAt(3).map((x) => x.item.id)).toContain("rosetta");
    for (const exts of Object.values(EXT_FOR_BASE)) expect(exts.length).toBeGreaterThan(0);
  });
  it("ラテアート：お手本どおりなら高得点、でたらめは低得点", () => {
    for (const k of ["heart", "rosetta", "tulip", "swan"]) {
      const ref = artPath(k);
      expect(ref.length).toBeGreaterThan(20);
      expect(artScore(resample(ref, 80), k)).toBeGreaterThanOrEqual(95);
      expect(artScore(resample([[0.05, 0.05], [0.95, 0.05], [0.95, 0.2]], 40), k)).toBeLessThan(40);
    }
    expect(gaugePrecision(50)).toBe(100); expect(gaugePrecision(58)).toBe(100); expect(gaugePrecision(0)).toBeLessThan(0 + 10);
  });
  it("お客さん20〜30人。質問は固定＋個別。味の希望は気分で変わる。ドリンクと矛盾しない感想", () => {
    expect(CUSTOMERS.length).toBeGreaterThanOrEqual(20); expect(CUSTOMERS.length).toBeLessThanOrEqual(30);
    expect(new Set(CUSTOMERS.map((c) => c.id)).size).toBe(CUSTOMERS.length);
    const c = CUSTOMERS[0];
    expect(questionsFor(c).length).toBe(7);
    for (const m of MOODS) for (const q of questionsFor(c)) expect(answerOf(c, m, q.id)).toBeTruthy();
    const hot = MOODS.find((m) => m.id === "hot")!, tired = MOODS.find((m) => m.id === "tired")!;
    expect(targetOf(c, hot).temp).toBeLessThanOrEqual(25);
    expect(targetOf(c, tired).sweet).toBeGreaterThan(c.base.sweet);
    // ぴったりの味に近づけた場合は高評価、まるで違えば低評価
    const t = targetOf(c, tired);
    const good = evaluate(c, tired, { ...D, sugar: 1, temp: 80 }, { grind: 100, art: 0 });
    const bad = evaluate(c, tired, { ...D, base: "espresso", ext: "machine", bean: "mandheling", grind: "xfine", extractPos: 100, temp: 100 }, { grind: 0, art: 0 });
    expect(good.satisfaction).toBeGreaterThan(bad.satisfaction);
    expect(["S", "A", "B", "C", "D"]).toContain(good.grade);
    expect(good.comment.join("")).toContain("コロンビア");
    expect(good.comment.join("")).toContain("ペーパードリップ");
    expect(good.exp).toBeGreaterThan(0); expect(t.temp).toBeGreaterThanOrEqual(0);
  });
  it("Sランクは簡単には取れない（ふつうのドリンクではSにならない）", () => {
    let s = 0, n = 0;
    for (const c of CUSTOMERS) for (const m of MOODS) { n++; if (evaluate(c, m, D, { grind: 100, art: 0 }).grade === "S") s++; }
    expect(s / n).toBeLessThan(0.02);
  });
});

describe("バリスタ：API", () => {
  it("1日3回まで。質問は3回まで。味・満足度・給料はサーバーで計算し、チケットは1回だけ付く。二重提出は不可", async () => {
    const before = await wallet(h.me.id);
    const st0 = (await h.call(h.me, "GET", "/api/gacha/barista")).body;
    expect(st0).toMatchObject({ maxPlays: 3, used: 0, left: 3, rank: 1, play: null });
    const s = await h.call(h.me, "POST", "/api/gacha/barista/start", {});
    expect(s.status).toBe(201);
    expect(JSON.stringify(s.body)).not.toMatch(/target|base":\{/);   // お客さんのひみつの好みは、画面に送らない
    expect(s.body.questions).toHaveLength(7);
    // 途中のプレイは、そのまま続きから（回数は増えない）
    const again = await h.call(h.me, "POST", "/api/gacha/barista/start", {});
    expect(again.body.playId).toBe(s.body.playId);
    // 質問
    const ids = s.body.questions.map((q: { id: string }) => q.id);
    for (let i = 0; i < 3; i++) expect((await h.call(h.me, "POST", "/api/gacha/barista/ask", { playId: s.body.playId, question: ids[i] })).status).toBe(200);
    expect((await h.call(h.me, "POST", "/api/gacha/barista/ask", { playId: s.body.playId, question: ids[3] })).status).toBe(409);
    expect((await h.call(h.me, "POST", "/api/gacha/barista/ask", { playId: s.body.playId, question: ids[0] })).status).toBe(200);   // 聞いた質問は、もう一度見られる
    expect((await h.call(h.me, "POST", "/api/gacha/barista/ask", { playId: s.body.playId, question: "xxx" })).status).toBe(400);
    expect((await h.call(h.partner, "POST", "/api/gacha/barista/ask", { playId: s.body.playId, question: ids[0] })).status).toBe(404);
    // 提出（解放前の材料は、拒否）
    const drink = { ...D, bean: "geisha" };
    expect((await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink, ops: { grind: 100, art: 0 } })).status).toBe(400);
    const f = await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: D, ops: { grind: 100, art: 0 } });
    expect(f.status).toBe(200);
    const r = f.body;
    expect(r.eval.satisfaction).toBeGreaterThanOrEqual(0);
    expect(r.tickets.total).toBe(DEFAULT_BARISTA_CFG.baseSalary[0] + DEFAULT_BARISTA_CFG.bonus[r.eval.grade as "S"]);
    expect(r.exp.total).toBe(r.eval.exp); expect(r.newHigh).toBe(true); expect(r.eval.comment.length).toBeGreaterThan(2);
    expect(await wallet(h.me.id)).toBe(before + r.tickets.total);
    expect((await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: D, ops: { grind: 100, art: 0 } })).status).toBe(409);
    expect(await wallet(h.me.id)).toBe(before + r.tickets.total);   // 二重付与なし
    // 残り2回。4回目は不可
    for (let i = 0; i < 2; i++) {
      const x = await h.call(h.me, "POST", "/api/gacha/barista/start", {});
      expect(x.status).toBe(201);
      expect((await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: x.body.playId, drink: D, ops: { grind: 50, art: 0 } })).status).toBe(200);
    }
    expect((await h.call(h.me, "POST", "/api/gacha/barista/start", {})).status).toBe(409);
    const st = (await h.call(h.me, "GET", "/api/gacha/barista")).body;
    expect(st).toMatchObject({ used: 3, left: 0, play: null }); expect(st.exp).toBeGreaterThan(0); expect(st.best).toBeGreaterThan(0);
    // CSRF・未ログイン
    expect((await h.call(h.partner, "POST", "/api/gacha/barista/start", {}, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "GET", "/api/gacha/barista", undefined, { noCookie: true })).status).toBe(401);
  });
  it("経験値がたまるとランクアップし、新しい材料が解放される。日付が変わると回数がもどる", async () => {
    await h.q(`update public.barista_plays set exp = 200 where user_id=$1 and finished_at is not null and id = (select id from public.barista_plays where user_id=$1 order by started_at limit 1)`, [h.me.id]);
    const st = (await h.call(h.me, "GET", "/api/gacha/barista")).body;
    expect(st.rank).toBeGreaterThanOrEqual(3);
    await h.q(`update public.barista_plays set day = $2 where user_id=$1`, [h.me.id, addDays(today, -2)]);   // 日付が変わった（=0:00をすぎた）想定
    const st2 = (await h.call(h.me, "GET", "/api/gacha/barista")).body;
    expect(st2).toMatchObject({ used: 0, left: 3 });
    const s = await h.call(h.me, "POST", "/api/gacha/barista/start", {});
    expect(s.body.rank).toBe(st2.rank);
    const locked = await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: { ...D, bean: "kenya" }, ops: { grind: 80, art: 0 } });
    expect(locked.status).toBe(400);   // ケニアはランク5で解放。いまはまだ使えない
    const ok = await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: { ...D, bean: "ethiopia" }, ops: { grind: 80, art: 0 } });
    expect(ok.status).toBe(200);   // エチオピアはランク2で解放済み
    expect(ok.body.exp.rank).toBeGreaterThanOrEqual(3);
  });
  it("その日の最高評価で競い、翌日以降、勝った人に勝ちボーナス（1回だけ）", async () => {
    const y = addDays(today, -1);
    const ins = (uid: string, sat: number) => h.q(`insert into public.barista_plays (user_id, day, customer, mood, rank_at_start, finished_at, satisfaction, grade, exp, tickets) values ($1,$2,'mina','tired',1, now(), $3, 'B', 10, 0)`, [uid, y, sat]);
    await h.q(`delete from public.barista_plays where day = $1`, [y]);
    await ins(h.me.id, 88); await ins(h.me.id, 60); await ins(h.partner.id, 75);
    const before = await wallet(h.me.id), pBefore = await wallet(h.partner.id);
    const st = (await h.call(h.me, "GET", "/api/gacha/barista")).body;
    expect(st.settled).toBe(DEFAULT_BARISTA_CFG.winBonus);
    expect(st.results[0]).toMatchObject({ day: y, me: 88, partner: 75, outcome: "win" });
    expect(await wallet(h.me.id)).toBe(before + DEFAULT_BARISTA_CFG.winBonus);
    expect((await h.call(h.me, "GET", "/api/gacha/barista")).body.settled).toBe(0);   // 2回目は、もらえない
    const ps = (await h.call(h.partner, "GET", "/api/gacha/barista")).body;
    expect(ps.settled).toBe(0); expect(await wallet(h.partner.id)).toBe(pBefore);
  });
  it("管理者（りな）だけが、給料・必要経験値・勝ちボーナスを変えられる", async () => {
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/barista")).status).toBe(403);
    const cfg = (await h.call(h.me, "GET", "/api/gacha/admin/barista")).body.config;
    expect(cfg).toEqual(DEFAULT_BARISTA_CFG);
    const bad = { ...cfg, expAt: [0, 50, 40, 60, 70, 80, 90, 100, 110, 120] };
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista", bad)).status).toBe(400);
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/barista", cfg)).status).toBe(403);
    const next = { ...cfg, baseSalary: [9, 9, 9, 9, 9, 9, 9, 9, 9, 9], winBonus: 7, maxPlays: 4 };
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista", next)).status).toBe(200);
    const st = (await h.call(h.partner, "GET", "/api/gacha/barista")).body;
    expect(st).toMatchObject({ maxPlays: 4, winBonus: 7 });
    await h.call(h.me, "PUT", "/api/gacha/admin/barista", cfg);
  });
});
