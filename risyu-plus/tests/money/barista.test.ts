import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { CATALOG, DEFAULT_BARISTA_CFG, artPath, artScore, computeTaste, extFor, gaugePrecision, rankOf, resample, salaryOf, unlockedAt, validateDrink, type Drink } from "@/lib/gacha/barista";
import { CUSTOMERS, MOODS, answerOf, evaluate, hintOf, questionsFor, targetOf } from "@/server/gacha/barista-content";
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
    for (const b of ["espresso", "drip", "cold"]) expect(extFor(b).length).toBeGreaterThan(0);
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
  it("お客さん20〜40人。質問は固定＋個別。味の希望は気分で変わる。ドリンクと矛盾しない感想", () => {
    expect(CUSTOMERS.length).toBeGreaterThanOrEqual(20); expect(CUSTOMERS.length).toBeLessThanOrEqual(40);
    expect(new Set(CUSTOMERS.map((c) => c.id)).size).toBe(CUSTOMERS.length);
    const c = CUSTOMERS[0];
    expect(questionsFor(c).length).toBe(7);
    for (const m of MOODS) for (const q of questionsFor(c)) expect(answerOf(c, m, q.id, "seed1")).toBeTruthy();
    const hot = MOODS.find((m) => m.id === "hot")!, tired = MOODS.find((m) => m.id === "tired")!;
    expect(targetOf(c, hot).temp).toBeLessThanOrEqual(25);
    expect(targetOf(c, tired).sweet).toBeGreaterThan(c.base.sweet);
    // ぴったりの味に近づけた場合は高評価、まるで違えば低評価
    const t = targetOf(c, tired);
    const good = evaluate(c, tired, { ...D, sugar: 1, temp: 80 }, { grind: 100, art: 0 }, CATALOG, "s1");
    const bad = evaluate(c, tired, { ...D, base: "espresso", ext: "machine", bean: "mandheling", grind: "xfine", extractPos: 100, temp: 100 }, { grind: 0, art: 0 }, CATALOG, "s1");
    expect(good.satisfaction).toBeGreaterThan(bad.satisfaction);
    expect(["S", "A", "B", "C", "D"]).toContain(good.grade);
    expect(good.comment.join("")).toContain("コロンビア");
    expect(good.comment.join("")).toContain("ペーパードリップ");
    expect(good.exp).toBeGreaterThan(0); expect(t.temp).toBeGreaterThanOrEqual(0);
  });
  it("Sランクは簡単には取れない（ふつうのドリンクではSにならない）", () => {
    let s = 0, n = 0;
    for (const c of CUSTOMERS) for (const m of MOODS) { n++; if (evaluate(c, m, D, { grind: 100, art: 0 }, CATALOG, "s2").grade === "S") s++; }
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

describe("バリスタ：性格・口ぐせ・お客様と材料の管理", () => {
  it("お客さんは34人以上、絵は0〜19、性格つき。同じ接客なら答えは同じ、聞いた答えは味の範囲（ヒント）と一致する", () => {
    expect(CUSTOMERS.length).toBeGreaterThanOrEqual(34);
    expect(new Set(CUSTOMERS.map((c) => c.id)).size).toBe(CUSTOMERS.length);
    for (const c of CUSTOMERS) { expect(c.sprite).toBeGreaterThanOrEqual(0); expect(c.sprite).toBeLessThan(20); expect(c.persona).toBeTruthy(); }
    const c = CUSTOMERS[0], m = MOODS[0];
    expect(answerOf(c, m, "sweet", "s1")).toBe(answerOf(c, m, "sweet", "s1"));
    const hint = hintOf(c, m, "sweet");
    expect(hint).not.toBeNull();
    const t = targetOf(c, m);
    expect(t.sweet).toBeGreaterThanOrEqual(hint!.lo); expect(t.sweet).toBeLessThanOrEqual(hint!.hi);
    expect(hintOf(c, m, "personal")).toBeNull();
  });
  it("口ぐせ（語尾）がつく人と、性格でしゃべり方が変わる", () => {
    const tail = CUSTOMERS.find((c) => c.tail);
    expect(tail).toBeTruthy();
    const said = MOODS.flatMap((m) => ["sweet", "bitter", "temp", "milk", "aroma"].map((q) => answerOf(tail!, m, q, "x") ?? "")).join("");
    expect(said).toContain(tail!.tail);
    const kinds = new Set(CUSTOMERS.map((c) => c.persona));
    expect(kinds.size).toBeGreaterThanOrEqual(8);
  });
  it("管理者だけが、お客様を追加・編集・おやすみ・削除できる。最低1人は来店させる", async () => {
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/barista/customers")).status).toBe(403);
    const list = (await h.call(h.me, "GET", "/api/gacha/admin/barista/customers")).body.customers;
    expect(list.length).toBe(CUSTOMERS.length);
    const body = { op: "save", enabled: true, customer: { sprite: 19, name: "テスト", emoji: "🦔", persona: "aneki", tail: "だぜ", hello: "やあ", q: "好きな色は？", a: "あか", bye: ["よかった", "うーん"], base: { sweet: 50, bitter: 50, acid: 50, body: 50, aroma: 50, milk: 50, temp: 50 } } };
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/barista/customers", body)).status).toBe(403);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", { ...body, customer: { ...body.customer, sprite: 20 } })).status).toBe(400);
    const r = await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", body);
    expect(r.status).toBe(200);
    const added = r.body.customers.find((c: { name: string }) => c.name === "テスト");
    expect(added).toMatchObject({ custom: true, enabled: true, persona: "aneki" });
    const e1 = await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", { op: "save", enabled: false, customer: { ...body.customer, id: added.id } });
    expect(e1.body.customers.find((c: { id: string }) => c.id === added.id).enabled).toBe(false);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", { op: "remove", id: added.id })).body.customers.some((c: { id: string }) => c.id === added.id)).toBe(false);
    // 全員おやすみにはできない
    const all = (await h.call(h.me, "GET", "/api/gacha/admin/barista/customers")).body.customers as { id: string }[];
    let lastStatus = 200;
    for (const c of all) {
      const full = all.find((x) => x.id === c.id) as unknown as Record<string, unknown>;
      const { enabled: _e, custom: _c, edited: _d, ...cu } = full; void _e; void _c; void _d;
      const rr = await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", { op: "save", enabled: false, customer: cu });
      lastStatus = rr.status; if (rr.status !== 200) break;
    }
    expect(lastStatus).not.toBe(200);
    for (const c of all) { const full = (await h.call(h.me, "GET", "/api/gacha/admin/barista/customers")).body.customers.find((x: { id: string }) => x.id === c.id); const { enabled: _e, custom: _c, edited: _d, ...cu } = full; void _e; void _c; void _d; await h.call(h.me, "PUT", "/api/gacha/admin/barista/customers", { op: "save", enabled: true, customer: cu }); }
  });
  it("材料：管理者だけが追加・編集。ゲームに必要な材料はかくせず、かくした材料は使えない。抽出方法はベースが必須", async () => {
    expect((await h.call(h.partner, "GET", "/api/gacha/admin/barista/items")).status).toBe(403);
    const mk = (cat: string, extra: object = {}) => ({ op: "save", cat, enabled: true, item: { name: "ためし", emoji: "🧪", rank: 1, note: "テスト", d: { sweet: 10 }, ...extra } });
    expect((await h.call(h.partner, "PUT", "/api/gacha/admin/barista/items", mk("bean"))).status).toBe(403);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", mk("ext"))).status).toBe(400);
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", mk("base"))).status).toBe(400);
    const r = await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", mk("bean"));
    expect(r.status).toBe(200);
    const added = r.body.items.find((x: { custom: boolean; cat: string }) => x.custom && x.cat === "bean");
    const st = (await h.call(h.partner, "GET", "/api/gacha/barista")).body;
    expect(st.catalog.bean.some((x: { id: string }) => x.id === added.item.id)).toBe(true);
    expect(validateDrink({ ...D, bean: added.item.id }, 1, st.catalog)).toBeNull();
    const hide = await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", { op: "save", cat: "bean", enabled: false, item: { ...added.item } });
    expect(hide.status).toBe(200);
    const st2 = (await h.call(h.partner, "GET", "/api/gacha/barista")).body;
    expect(validateDrink({ ...D, bean: added.item.id }, 1, st2.catalog)).not.toBeNull();
    const prot = (await h.call(h.me, "GET", "/api/gacha/admin/barista/items")).body.items.find((x: { cat: string; item: { id: string } }) => x.cat === "bean" && x.item.id === "colombia");
    expect(prot.locked).toBe(true);
    const tryHide = await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", { op: "save", cat: "bean", enabled: false, item: prot.item });
    const st3 = (await h.call(h.partner, "GET", "/api/gacha/barista")).body;
    expect(st3.catalog.bean.some((x: { id: string }) => x.id === "colombia")).toBe(true);
    void tryHide;
    expect((await h.call(h.me, "PUT", "/api/gacha/admin/barista/items", { op: "remove", cat: "bean", id: added.item.id })).status).toBe(200);
  });
  it("お客さんの好みメモは、本人の来店記録だけから作られる", async () => {
    const r = await h.call(h.partner, "GET", `/api/gacha/barista/customer?id=${CUSTOMERS[0].id}`);
    expect(r.status).toBe(200);
    expect(r.body.customer.name).toBe(CUSTOMERS[0].name);
    expect(typeof r.body.visits).toBe("number");
    expect((await h.call(h.partner, "GET", "/api/gacha/barista/customer?id=!!")).status).toBe(400);
  });
});

describe("赤丸（バッジ）", () => {
  it("見た日時より新しいものだけが数えられる。はじめて（Cookieなし）は数えない", async () => {
    const { parseSeen } = await import("../../src/server/gacha/badges");
    expect(Object.keys(parseSeen("draw:2027-01-02T00:00:00.000Z,xx:1,dex:bad"))).toEqual(["draw"]);
    const hourAgo = new Date(Date.now() - 3600_000).toISOString(), ahead = new Date(Date.now() + 3600_000).toISOString();
    await h.q(`insert into public.gacha_themes (id, name, kind, starts_at, published) values ('badge-t','新テーマ','permanent', now() - interval '1 minute', true) on conflict do nothing`);
    await h.q(`insert into public.gacha_parts (id, theme_id, name, category, rarity) values ('badge-p','badge-t','新パーツ','acc','N') on conflict do nothing`);
    await h.q(`insert into public.gacha_items (user_id, part_id) select id, 'badge-p' from public.users where nickname is not null limit 1 on conflict do nothing`);
    const uid = (await h.q(`select user_id from public.gacha_items where part_id='badge-p'`))[0].user_id as string;
    const { getBadges } = await import("../../src/server/gacha/badges");
    const a = await getBadges(uid, parseSeen(`draw:${hourAgo},dress:${hourAgo},dex:${hourAgo},album:${hourAgo}`));
    expect(a.draw).toBeGreaterThanOrEqual(1); expect(a.dress).toBe(1); expect(a.dex).toBe(1);
    const b = await getBadges(uid, parseSeen(`draw:${ahead},dress:${ahead},dex:${ahead},album:${ahead}`));
    expect(b.draw).toBe(0); expect(b.dress).toBe(0); expect(b.dex).toBe(0);
    const c = await getBadges(uid, {});
    expect(c.draw + c.dress + c.dex + c.album).toBe(0);
    const r = await h.call(h.me, "GET", "/api/gacha/badges");
    expect(r.status).toBe(200); expect(typeof r.body.total).toBe("number");
  });
});

describe("テストプレイ・お客様図鑑・少しずつ注ぐ操作", () => {
  it("テストプレイは、回数・経験値・チケット・記録に数えない。途中から続けられる", async () => {
    const u = h.partner;
    const before = (await h.call(u, "GET", "/api/gacha/barista")).body;
    const w0 = await wallet(u.id);
    const s = await h.call(u, "POST", "/api/gacha/barista/start", { test: true });
    expect(s.status).toBe(201);
    const again = await h.call(u, "POST", "/api/gacha/barista/start", { test: true });
    expect(again.body.playId).toBe(s.body.playId);                                   // 続きから
    expect(s.body.rank).toBe(10);                                                    // 動作確認用：材料は全部使える
    const mid = (await h.call(u, "GET", "/api/gacha/barista")).body;
    expect(mid.left).toBe(before.left); expect(mid.used).toBe(before.used);
    expect(mid.play?.playId).toBe(before.play?.playId);                              // 本番の途中プレイには、まざらない
    expect(mid.testPlay.playId).toBe(s.body.playId);
    const f = await h.call(u, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: D, ops: { grind: 100, art: 0, pour: 100 } });
    expect(f.status).toBe(200);
    expect(f.body.test).toBe(true); expect(f.body.eval.exp).toBe(0); expect(f.body.tickets.total).toBe(0);
    const after = (await h.call(u, "GET", "/api/gacha/barista")).body;
    expect(after.left).toBe(before.left); expect(after.exp).toBe(before.exp); expect(after.visits).toBe(before.visits);
    expect(after.high).toBe(before.high); expect(after.best).toBe(before.best); expect(after.testPlay).toBeNull();
    expect(await wallet(u.id)).toBe(w0);
    const r2 = await h.call(u, "POST", "/api/gacha/barista/finish", { playId: s.body.playId, drink: D, ops: { grind: 1, art: 0 } });
    expect(r2.status).toBe(409);                                                     // 二重には終えられない
  });
  it("お客様図鑑：会っていないお客さんは、名前をかくす。テストでは会ったことにならない", async () => {
    const r = await h.call(h.me, "GET", "/api/gacha/barista/customers");
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThanOrEqual(30);
    for (const c of r.body) if (!c.met) { expect(c.name).toBe("？？？"); expect(c.persona).toBe(""); expect(c.visits).toBe(0); }
    const t = await h.call(h.me, "POST", "/api/gacha/barista/start", { test: true });
    const pick = (b: { id: string; visits: number }[]) => b.find((c) => c.id === t.body.customer.id)!.visits;
    const v0 = pick(r.body);
    await h.call(h.me, "POST", "/api/gacha/barista/finish", { playId: t.body.playId, drink: D, ops: { grind: 50, art: 0 } });
    expect(pick((await h.call(h.me, "GET", "/api/gacha/barista/customers")).body)).toBe(v0);
  });
  it("抽出の操作点：少しずつ注げた割合（ops.pour）が、そのまま操作点になる。ないときは従来どおり", () => {
    const c = CUSTOMERS[0], m = MOODS[0];
    const a = evaluate(c, m, D, { grind: 80, art: 0, pour: 100 }, CATALOG, "x"), b = evaluate(c, m, D, { grind: 80, art: 0, pour: 0 }, CATALOG, "x");
    expect(a.scores.operation).toBe(90); expect(b.scores.operation).toBe(40);
    expect(evaluate(c, m, D, { grind: 80, art: 0 }, CATALOG, "x").scores.operation).toBe(90);
    const mk = evaluate(c, m, { ...D, milk: "whole", milkPos: 0 }, { grind: 80, art: 0, pour: 100 }, CATALOG, "x");
    expect(mk.scores.operation).toBe(90);                                            // ミルクの量は、操作点に入らない
  });
});
