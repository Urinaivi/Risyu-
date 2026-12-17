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
  const P = (id: string, category: any, placement: any = null): PartLite => ({ id, category, placement, imagePath: `/${id}.png` });
  const parts = new Map([P("t", "top"), P("t2", "top"), P("b", "bottom"), P("o", "onepiece"), P("e", "eyes"), P("h", "front_hair"), P("bh", "back_hair"), P("s", "shoes"), P("au", "aura", { x: 1, y: 2, w: 3, h: 4, rot: 5 }), P("a1", "acc"), P("a2", "acc")].map((p) => [p.id, p]));
  const get = (id: string) => parts.get(id);
  const srcs = (eq: any) => layerList(eq, get).map((l) => l.src);
  it("ワンピースを着るとトップス・ボトムスが外れ、脱いでも戻らない", () => {
    let eq = toggleItem(toggleItem({ items: [] }, parts.get("t")!, get).eq, parts.get("b")!, get).eq;
    expect(eq.items.sort()).toEqual(["b", "t"]);
    eq = toggleItem(eq, parts.get("o")!, get).eq;
    expect(eq.items).toEqual(["o"]);
    eq = toggleItem(eq, parts.get("o")!, get).eq;
    expect(eq.items).toEqual([]);
    expect(toggleItem({ items: ["o"] }, parts.get("t")!, get).eq.items).toEqual(["t"]);
  });
  it("重なり順：オーラ＜後ろ髪＜ベースボディ＜服＜靴＜顔＜前髪＜アクセサリー。服・アクセサリーは着けた順に上へ", () => {
    const eq = { items: ["a1", "h", "e", "s", "t", "bh", "au", "a2"] };
    expect(srcs(eq)).toEqual(["/au.png", "/bh.png", "/gacha/base_body.png", "/t.png", "/s.png", "/e.png", "/h.png", "/a1.png", "/a2.png"]);
    // 着けなおすと一番上へ
    let w = toggleItem({ items: ["t", "b"] }, parts.get("t")!, get).eq;   // 外す
    w = toggleItem(w, parts.get("t")!, get).eq;                         // 着る
    expect(srcs(w).filter((x) => x === "/t.png" || x === "/b.png")).toEqual(["/b.png", "/t.png"]);
    // 同じカテゴリは置き換え
    expect(toggleItem({ items: ["t"] }, parts.get("t2")!, get).eq.items).toEqual(["t2"]);
  });
  it("位置・大きさ・角度が指定されたパーツはその通りに、無いものはキャンバス全体に重なる", () => {
    const l = layerList({ items: ["au", "t"] }, get);
    expect(l[0]).toMatchObject({ x: 1, y: 2, w: 3, h: 4, rot: 5, fit: false });
    expect(l.find((x) => x.src === "/t.png")).toMatchObject({ x: 0, y: 0, w: 143, h: 146, fit: true });
  });
  it("単独のオーラは、着るとほかのオーラが外れ、あとからほかのオーラを着ると単独のが外れる", () => {
    const m = new Map<string, PartLite>([["x", P("x", "aura")], ["y", P("y", "aura")], ["s", { ...P("s", "aura"), solo: true }]]);
    const g = (id: string) => m.get(id);
    expect(toggleItem({ items: ["x", "y"] }, m.get("s")!, g).eq.items).toEqual(["s"]);
    expect(toggleItem({ items: ["s"] }, m.get("x")!, g).eq.items).toEqual(["x"]);
    expect(toggleItem({ items: ["x"] }, m.get("y")!, g).eq.items).toEqual(["x", "y"]);
  });
  it("アクセサリーは6個まで", () => {
    let eq: any = { items: [] };
    const all = new Map<string, PartLite>();
    for (let i = 0; i < 7; i++) all.set(`a${i}`, P(`a${i}`, "acc"));
    const g = (id: string) => all.get(id);
    for (let i = 0; i < 6; i++) eq = toggleItem(eq, all.get(`a${i}`)!, g).eq;
    expect(toggleItem(eq, all.get("a6")!, g).error).toBeTruthy();
  });
});

describe("着せ替え", () => {
  it("最初は初期の見た目。初期パーツは全員が持っている", async () => {
    const d = (await h.call(h.me, "GET", "/api/gacha/dress")).body;
    expect(d.equipment).toEqual(DEFAULT_EQUIPMENT);
    expect(d.owned.map((p: any) => p.id).sort()).toEqual(["starter-back", "starter-eyes", "starter-front", "starter-mouth"]);
  });
  it("持っていないパーツ・カテゴリ違い・ワンピースとの同時着用は保存できない。保存するまで本番に反映されない", async () => {
    expect((await save(h.me, { items: ["fantasy-4"] })).status).toBe(400);
    expect((await save(h.me, { items: ["fantasy-3"] })).status).toBe(400);
    await give(h.me.id, "fantasy-4"); await give(h.me.id, "fantasy-9");   // top / onepiece
    expect((await save(h.me, { items: ["fantasy-4", "fantasy-9"] })).status).toBe(400);
    expect((await save(h.me, { items: ["fantasy-3"] })).status).toBe(400);
    const before = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe).layers;
    expect(before.map((l: any) => l.src)).not.toContain("/gacha/parts/fantasy-4.png");
    const ok = await save(h.me, { items: [...DEFAULT_EQUIPMENT.items, "fantasy-4"] }, "ひめ");
    expect(ok.status).toBe(200);
    const after = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe);
    expect(after.layers.map((l: any) => l.src)).toContain("/gacha/parts/fantasy-4.png");
    expect(after.avatarName).toBe("ひめ");
  });
  it("相手のアバターは見えるが、自分の保存は相手に影響しない（相手は編集できない）", async () => {
    const v = (await h.call(h.partner, "GET", "/api/gacha/avatars")).body;
    expect(v.avatars).toHaveLength(2);
    expect(v.avatars[0].isMe).toBe(true);
    const mine = v.avatars.find((a: any) => a.nickname === "りな");
    expect(mine.layers.map((l: any) => l.src)).toContain("/gacha/parts/fantasy-4.png");
    const partnerSelf = v.avatars.find((a: any) => a.isMe);
    expect(partnerSelf.layers.map((l: any) => l.src)).not.toContain("/gacha/parts/fantasy-4.png");
    expect((await h.q(`select count(*)::int n from public.gacha_avatars where user_id=$1`, [h.partner.id]))[0].n).toBe(0);
    // 相手のIDを指定する手段が無い：自分の保存は常に自分の行
    await save(h.partner, DEFAULT_EQUIPMENT);
    expect((await h.q(`select name from public.gacha_avatars where user_id=$1`, [h.me.id]))[0].name).toBe("ひめ");
  });
  it("コーデは何個でも作れるが、同じ名前は付けられない。名前は20文字まで", async () => {
    const eq = DEFAULT_EQUIPMENT;
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) { const r = await h.call(h.me, "POST", "/api/gacha/outfits", { name: `コーデ${i}`, equipment: eq }); expect(r.status).toBe(201); ids.push(r.body.outfit.id); }
    expect((await h.call(h.me, "POST", "/api/gacha/outfits", { name: "コーデ3", equipment: eq })).status).toBe(409);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits", { name: "あ".repeat(21), equipment: eq })).status).toBe(400);
    expect((await h.call(h.me, "PATCH", `/api/gacha/outfits/${ids[0]}`, { name: "コーデ1" })).status).toBe(409);
    expect((await h.call(h.partner, "POST", "/api/gacha/outfits", { name: "コーデ3", equipment: eq })).status).toBe(201);   // 別の人は同じ名前でよい
    await h.call(h.partner, "DELETE", `/api/gacha/outfits/${(await h.call(h.partner, "GET", "/api/gacha/dress")).body.outfits[0].id}`);
  });
  it("コーデの名前変更・並べ替え・削除ができ、他人のものは触れない", async () => {
    const list = (await h.call(h.me, "GET", "/api/gacha/dress")).body.outfits;
    expect(list).toHaveLength(12);
    const ids = list.map((o: any) => o.id);
    expect((await h.call(h.partner, "DELETE", `/api/gacha/outfits/${ids[0]}`)).status).toBe(404);
    expect((await h.call(h.partner, "PATCH", `/api/gacha/outfits/${ids[0]}`, { name: "のっとり" })).status).toBe(404);
    expect((await h.call(h.me, "PATCH", `/api/gacha/outfits/${ids[0]}`, { name: "あたらしい名前" })).status).toBe(200);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits/reorder", { ids: [...ids].reverse() })).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.outfits[0].id).toBe(ids[11]);
    expect((await h.call(h.me, "POST", "/api/gacha/outfits/reorder", { ids: ids.slice(1) })).status).toBe(400);
    expect((await h.call(h.me, "DELETE", `/api/gacha/outfits/${ids[0]}`)).status).toBe(200);
    expect((await h.q(`select count(*)::int n from public.gacha_outfits where user_id=$1`, [h.me.id]))[0].n).toBe(11);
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

describe("着せ替えの下書き", () => {
  it("途中の状態をサーバーに残せて、着せ替え画面で返ってくる。本人の分だけ。消せる", async () => {
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.draft).toBeNull();
    const base = (await h.call(h.me, "GET", "/api/gacha/dress")).body.equipment.items;
    expect((await h.call(h.me, "PUT", "/api/gacha/dress-draft", { items: ["starter-eyes"], base })).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.draft).toEqual({ items: ["starter-eyes"], base });
    expect((await h.call(h.partner, "GET", "/api/gacha/dress")).body.draft).toBeNull();
    expect((await h.call(h.me, "PUT", "/api/gacha/dress-draft", { items: new Array(41).fill("x"), base })).status).toBe(400);
    expect((await h.call(h.me, "DELETE", "/api/gacha/dress-draft")).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.draft).toBeNull();
  });
});
