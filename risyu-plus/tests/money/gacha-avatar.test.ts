/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_EQUIPMENT, layerList, toggleItem, type PartLite } from "@/lib/gacha/avatar";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); await h.call(h.me, "GET", "/api/gacha/dress"); });
afterAll(async () => { await h.close(); });

const give = (u: string, part: string, count = 1) =>
  h.q(`insert into public.gacha_items (user_id, part_id, count) values ($1,$2,$3) on conflict (user_id, part_id) do update set count=$3`, [u, part, count]);
const save = (u: any, equipment: any, name?: string) => h.call(u, "PUT", "/api/gacha/avatar", { equipment, name });

describe("装備ルール（純関数）", () => {
  const P = (id: string, category: any, layerOrder: number): PartLite => ({ id, category, layerOrder, imagePath: `/${id}.png` });
  const parts = new Map([P("t", "top", 80), P("b", "bottom", 90), P("o", "onepiece", 70), P("e", "eyes", 50)].map((p) => [p.id, p]));
  it("ワンピースを着るとトップス・パンツが外れ、表示からも消える", () => {
    let eq = toggleItem(toggleItem({ slots: {}, acc: [] }, parts.get("t")!).eq, parts.get("b")!).eq;
    expect(Object.keys(eq.slots).sort()).toEqual(["bottom", "top"]);
    eq = toggleItem(eq, parts.get("o")!).eq;
    expect(eq.slots).toEqual({ onepiece: "o" });
    const both = { slots: { onepiece: "o", top: "t" }, acc: [] };
    expect(layerList(both, (id) => parts.get(id))).toEqual(["/gacha/base_body.png", "/o.png"]);
  });
  it("アクセサリーは6個まで", () => {
    let eq = { slots: {}, acc: [] as string[] };
    for (let i = 0; i < 6; i++) eq = toggleItem(eq, { id: `a${i}`, category: "acc", layerOrder: 110, imagePath: null }).eq;
    expect(toggleItem(eq, { id: "a6", category: "acc", layerOrder: 110, imagePath: null }).error).toBeTruthy();
  });
});

describe("着せ替え", () => {
  it("最初は初期の見た目。初期パーツは全員が持っている", async () => {
    const d = (await h.call(h.me, "GET", "/api/gacha/dress")).body;
    expect(d.equipment).toEqual(DEFAULT_EQUIPMENT);
    expect(d.owned.map((p: any) => p.id).sort()).toEqual(["starter-back", "starter-eyes", "starter-front", "starter-mouth"]);
  });
  it("持っていないパーツ・カテゴリ違い・ワンピースとの同時着用は保存できない。保存するまで本番に反映されない", async () => {
    expect((await save(h.me, { slots: { top: "fantasy-4" }, acc: [] })).status).toBe(400);
    expect((await save(h.me, { slots: { top: "fantasy-3" }, acc: [] })).status).toBe(400);
    await give(h.me.id, "fantasy-4"); await give(h.me.id, "fantasy-9");   // top / onepiece
    expect((await save(h.me, { slots: { top: "fantasy-4", onepiece: "fantasy-9" }, acc: [] })).status).toBe(400);
    expect((await save(h.me, { slots: { top: "fantasy-3" }, acc: [] })).status).toBe(400);
    const before = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe).layers;
    expect(before).not.toContain("/gacha/parts/fantasy-4.png");
    const ok = await save(h.me, { slots: { ...DEFAULT_EQUIPMENT.slots, top: "fantasy-4" }, acc: [] }, "ひめ");
    expect(ok.status).toBe(200);
    const after = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe);
    expect(after.layers).toContain("/gacha/parts/fantasy-4.png");
    expect(after.avatarName).toBe("ひめ");
  });
  it("相手のアバターは見えるが、自分の保存は相手に影響しない（相手は編集できない）", async () => {
    const v = (await h.call(h.partner, "GET", "/api/gacha/avatars")).body;
    expect(v.avatars).toHaveLength(2);
    expect(v.avatars[0].isMe).toBe(true);
    const mine = v.avatars.find((a: any) => a.nickname === "りな");
    expect(mine.layers).toContain("/gacha/parts/fantasy-4.png");
    const partnerSelf = v.avatars.find((a: any) => a.isMe);
    expect(partnerSelf.layers).not.toContain("/gacha/parts/fantasy-4.png");
    expect((await h.q(`select count(*)::int n from public.gacha_avatars where user_id=$1`, [h.partner.id]))[0].n).toBe(0);
    // 相手のIDを指定する手段が無い：自分の保存は常に自分の行
    await save(h.partner, DEFAULT_EQUIPMENT);
    expect((await h.q(`select name from public.gacha_avatars where user_id=$1`, [h.me.id]))[0].name).toBe("ひめ");
  });
  it("コーデは10種類まで", async () => {
    const eq = DEFAULT_EQUIPMENT;
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) { const r = await h.call(h.me, "POST", "/api/gacha/outfits", { name: `コーデ${i}`, equipment: eq }); expect(r.status).toBe(201); ids.push(r.body.outfit.id); }
    expect((await h.call(h.me, "POST", "/api/gacha/outfits", { name: "11個目", equipment: eq })).status).toBe(409);
  });
  it("コーデの名前変更・並べ替え・削除ができ、他人のものは触れない", async () => {
    const list = (await h.call(h.me, "GET", "/api/gacha/dress")).body.outfits;
    expect(list).toHaveLength(10);
    const ids = list.map((o: any) => o.id);
    expect((await h.call(h.partner, "DELETE", `/api/gacha/outfits/${ids[0]}`)).status).toBe(404);
    expect((await h.call(h.partner, "PATCH", `/api/gacha/outfits/${ids[0]}`, { name: "のっとり" })).status).toBe(404);
    expect((await h.call(h.me, "PATCH", `/api/gacha/outfits/${ids[0]}`, { name: "あたらしい名前" })).status).toBe(200);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits/reorder", { ids: [...ids].reverse() })).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.outfits[0].id).toBe(ids[9]);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits/reorder", { ids: ids.slice(1) })).status).toBe(400);
    expect((await h.call(h.me, "DELETE", `/api/gacha/outfits/${ids[0]}`)).status).toBe(200);
    expect((await h.q(`select count(*)::int n from public.gacha_outfits where user_id=$1`, [h.me.id]))[0].n).toBe(9);
  });
});

describe("図鑑", () => {
  it("テーマごとの全パーツと持っている数が返り、未入手は0。終了したテーマも残る。初期パーツは含まれない", async () => {
    await h.q(`update public.gacha_themes set ends_at = now() - interval '1 hour', starts_at = now() - interval '2 days' where id='winter'`);
    await give(h.me.id, "fantasy-4", 3);
    const d = (await h.call(h.me, "GET", "/api/gacha/dex")).body;
    expect(d.themes.find((t: any) => t.id === "winter").ended).toBe(true);
    expect(d.themes.map((t: any) => t.id)).not.toContain("starter");
    expect(d.parts.filter((p: any) => p.themeId === "winter")).toHaveLength(20);
    expect(d.parts.find((p: any) => p.id === "fantasy-4").count).toBe(3);
    expect(d.parts.find((p: any) => p.id === "fantasy-5").count).toBe(0);
  });
});

describe("ガチャアルバム（本人だけ）", () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300, 3)]).toString("base64");
  const meta = { themeName: "ファンタジー", count: 1, at: new Date().toISOString() };
  it("保存でき、本人だけが一覧・画像を取り出せる。形式の違うものは拒否", async () => {
    const r = await h.call(h.me, "POST", "/api/gacha/albums", { mime: "image/png", data: PNG, meta });
    expect(r.status).toBe(201);
    const id = r.body.id;
    expect((await h.call(h.me, "GET", "/api/gacha/albums")).body.albums).toHaveLength(1);
    expect((await h.call(h.partner, "GET", "/api/gacha/albums")).body.albums).toHaveLength(0);
    const mine = await h.call(h.me, "GET", `/api/gacha/albums/${id}`);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/png");
    expect((await h.call(h.partner, "GET", `/api/gacha/albums/${id}`)).status).toBe(404);
    expect((await h.call(h.partner, "DELETE", `/api/gacha/albums/${id}`)).status).toBe(404);
    expect((await h.call(h.me, "POST", "/api/gacha/albums", { mime: "image/jpeg", data: PNG, meta })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/gacha/albums", { mime: "image/png", data: "<script>".padEnd(120, "a"), meta })).status).toBe(400);
    expect((await h.call(h.me, "GET", `/api/gacha/albums/${id}`, undefined, { noCookie: true })).status).toBe(401);
    expect((await h.call(h.me, "DELETE", `/api/gacha/albums/${id}`)).status).toBe(200);
  });
  it("新しい60枚だけ残る", async () => {
    for (let i = 0; i < 62; i++) await h.call(h.me, "POST", "/api/gacha/albums", { mime: "image/png", data: PNG, meta });
    expect((await h.q(`select count(*)::int n from public.gacha_albums where user_id=$1`, [h.me.id]))[0].n).toBe(60);
  });
});

describe("パーツ交換", () => {
  const cnt = async (u: string, p: string) => (await h.q(`select count from public.gacha_items where user_id=$1 and part_id=$2`, [u, p]))[0]?.count ?? 0;
  const req = (u: any, g: string, w: string) => h.call(u, "POST", "/api/gacha/exchange", { give: g, want: w });
  it("ダブり分だけ出せる（手元に1個は残す）。申請中は所持が変わらず、押さえられた分は二重に出せない", async () => {
    await give(h.me.id, "classical-0", 2); await give(h.partner.id, "classical-1", 3); await give(h.me.id, "classical-2", 1); await give(h.partner.id, "classical-3", 1);
    expect((await req(h.me, "classical-2", "classical-1")).status).toBe(409);   // 自分に余りが無い
    expect((await req(h.me, "classical-0", "classical-3")).status).toBe(409);   // 相手に余りが無い
    const a = await req(h.me, "classical-0", "classical-1");
    expect(a.status).toBe(201);
    expect([await cnt(h.me.id, "classical-0"), await cnt(h.partner.id, "classical-1")]).toEqual([2, 3]);   // 承認まで変わらない
    expect((await req(h.me, "classical-0", "classical-1")).status).toBe(409);   // 同じ1個を二重に出せない
    const view = (await h.call(h.partner, "GET", "/api/gacha/exchange")).body;
    expect(view.incoming).toHaveLength(1);
    expect((await h.call(h.partner, "GET", "/api/gacha/avatars")).body.incomingExchanges).toBe(1);
    expect((await h.call(h.me, "GET", "/api/gacha/avatars")).body.incomingExchanges).toBe(0);
    (globalThis as any).__ex = a.body.id;
  });
  it("申請した本人は承認できない。承認すると成立し、二重には実行されない", async () => {
    const id = (globalThis as any).__ex;
    expect((await h.call(h.me, "POST", `/api/gacha/exchange/${id}/accept`, {})).status).toBe(403);
    expect((await h.call(h.partner, "POST", `/api/gacha/exchange/${id}/cancel`, {})).status).toBe(403);
    const [a, b] = await Promise.all([h.call(h.partner, "POST", `/api/gacha/exchange/${id}/accept`, {}), h.call(h.partner, "POST", `/api/gacha/exchange/${id}/accept`, {})]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([await cnt(h.me.id, "classical-0"), await cnt(h.partner.id, "classical-0")]).toEqual([1, 1]);
    expect([await cnt(h.me.id, "classical-1"), await cnt(h.partner.id, "classical-1")]).toEqual([1, 2]);
    expect((await h.call(h.partner, "POST", `/api/gacha/exchange/${id}/accept`, {})).status).toBe(409);
  });
  it("断る・取り消すと成立せず、所持は変わらない。第三者・他人の交換は触れない", async () => {
    await give(h.me.id, "classical-4", 2); await give(h.partner.id, "classical-5", 2);
    const a = await req(h.me, "classical-4", "classical-5");
    expect((await h.call(h.partner, "POST", `/api/gacha/exchange/${a.body.id}/decline`, {})).status).toBe(200);
    const b = await req(h.partner, "classical-5", "classical-4");
    expect((await h.call(h.me, "POST", `/api/gacha/exchange/${b.body.id}/decline`, {})).status).toBe(200);
    const c = await req(h.me, "classical-4", "classical-5");
    expect((await h.call(h.me, "POST", `/api/gacha/exchange/${c.body.id}/cancel`, {})).status).toBe(200);
    expect((await h.call(h.partner, "POST", `/api/gacha/exchange/${c.body.id}/accept`, {})).status).toBe(409);
    expect([await cnt(h.me.id, "classical-4"), await cnt(h.partner.id, "classical-5")]).toEqual([2, 2]);
    expect((await h.call(h.me, "POST", `/api/gacha/exchange/${randomUUID()}/cancel`, {})).status).toBe(404);
  });
  it("承認前に数が減ったら成立しない", async () => {
    const a = await req(h.me, "classical-4", "classical-5");
    await give(h.me.id, "classical-4", 1);   // ダブりが無くなった
    expect((await h.call(h.partner, "POST", `/api/gacha/exchange/${a.body.id}/accept`, {})).status).toBe(409);
    expect([await cnt(h.me.id, "classical-4"), await cnt(h.partner.id, "classical-5")]).toEqual([1, 2]);
  });
});

describe("SECRET通知", () => {
  it("SECRETを引くと、二人のホームに誰が引いたか出る", async () => {
    await h.q(`update public.gacha_rates set percent = case when rarity='SECRET' then 100 else 0 end where slot='normal'`);
    await h.q(`insert into public.gacha_wallets (user_id,tickets) values ($1,1000) on conflict (user_id) do update set tickets=1000`, [h.partner.id]);
    const r = await h.call(h.partner, "POST", "/api/gacha/draw", { themeId: "fantasy", count: 1, requestId: randomUUID() });
    expect(r.body.pulls[0].rarity).toBe("SECRET");
    for (const u of [h.me, h.partner]) {
      const s = (await h.call(u, "GET", "/api/gacha/avatars")).body.secrets;
      expect(s[0]).toMatchObject({ nickname: "かれ", partName: "天使の羽" });
    }
  });
});
