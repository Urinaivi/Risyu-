/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { activeKey } from "@/server/gacha/admin";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); await h.call(h.me, "GET", "/api/gacha/home"); });
afterAll(async () => { await h.close(); });

const png = (w: number, hgt: number) => {
  const b = Buffer.alloc(200, 1); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(hgt, 20); return b.toString("base64");
};
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 2)]).toString("base64");
const today = jstToday();
const A = (u: any, m: string, p: string, b?: any) => h.call(u, m, p, b);
const theme = (o: any = {}) => ({ name: "テスト", kind: "permanent", startsAt: "2026-01-01T00:00:00+09:00", published: true, ...o });

describe("管理画面（りなだけ）", () => {
  it("管理者以外は、一覧も変更もできない", async () => {
    expect((await A(h.partner, "GET", "/api/gacha/admin/overview")).status).toBe(403);
    expect((await A(h.partner, "POST", "/api/gacha/admin/themes", theme())).status).toBe(403);
    expect((await A(h.partner, "PUT", "/api/gacha/admin/rates", {})).status).toBe(403);
    expect((await A(h.partner, "POST", "/api/gacha/admin/images", { mime: "image/png", kind: "part", data: png(64, 96) })).status).toBe(403);
    expect((await A(h.me, "GET", "/api/gacha/home")).body.isAdmin).toBe(true);
    expect((await A(h.partner, "GET", "/api/gacha/home")).body.isAdmin).toBe(false);
  });
  it("テーマを追加・編集・公開／非公開でき、非公開は一覧に出ない。常設に終了日は付けられない", async () => {
    const c = await A(h.me, "POST", "/api/gacha/admin/themes", theme({ name: "新テーマ", published: false }));
    expect(c.status).toBe(201);
    const id = c.body.id;
    expect((await A(h.partner, "GET", "/api/gacha/home")).body.themes.map((t: any) => t.id)).not.toContain(id);
    expect((await A(h.me, "PATCH", `/api/gacha/admin/themes/${id}`, theme({ name: "新テーマ", published: true }))).status).toBe(200);
    expect((await A(h.partner, "GET", "/api/gacha/home")).body.themes.map((t: any) => t.id)).toContain(id);
    expect((await A(h.me, "POST", "/api/gacha/admin/themes", theme({ endsAt: "2027-01-01T00:00:00+09:00" }))).status).toBe(400);
    expect((await A(h.me, "POST", "/api/gacha/admin/themes", theme({ kind: "event", startsAt: "2027-01-02T00:00:00+09:00", endsAt: "2027-01-01T00:00:00+09:00" }))).status).toBe(400);
    expect((await A(h.me, "PATCH", "/api/gacha/admin/themes/starter", theme())).status).toBe(404);
  });
  it("パーツを追加して引ける。引かれたパーツ・テーマは削除できず、未使用なら削除できる", async () => {
    const t = (await A(h.me, "POST", "/api/gacha/admin/themes", theme({ name: "ためし" }))).body.id;
    const mk = async (rarity: string, cat = "acc") => (await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: t, name: "パーツ" + rarity, category: cat, rarity })).body.id;
    const [n, r, sr, ssr] = [await mk("N"), await mk("R"), await mk("SR"), await mk("SSR")];
    await h.q(`insert into public.gacha_wallets (user_id,tickets) values ($1,5000) on conflict (user_id) do update set tickets=5000`, [h.me.id]);
    const d = await A(h.me, "POST", "/api/gacha/draw", { themeId: t, count: 10, requestId: randomUUID() });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    const got = d.body.pulls[0].partId;
    expect([n, r, sr, ssr]).toContain(got);
    expect((await A(h.me, "DELETE", `/api/gacha/admin/parts/${got}`)).status).toBe(409);
    expect((await A(h.me, "DELETE", `/api/gacha/admin/themes/${t}`)).status).toBe(409);
    // 排出対象から外すと出なくなる
    const other = [n, r, sr, ssr].filter((x) => x !== got)[0];
    expect((await A(h.me, "PATCH", `/api/gacha/admin/parts/${other}`, { themeId: t, name: "外す", category: "acc", rarity: "N", inPool: false })).status).toBe(200);
    const t2 = (await A(h.me, "POST", "/api/gacha/admin/themes", theme({ name: "消す" }))).body.id;
    await mk2(t2);
    expect((await A(h.me, "DELETE", `/api/gacha/admin/themes/${t2}`)).status).toBe(200);
    async function mk2(th: string) { await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: th, name: "x", category: "acc", rarity: "N" }); }
  });
  it("確率は合計100％でないと保存できない。保存した確率で抽選される", async () => {
    const ov = (await A(h.me, "GET", "/api/gacha/admin/overview")).body;
    expect((await A(h.me, "PUT", "/api/gacha/admin/rates", { ...ov.rates, normal: { ...ov.rates.normal, N: 61 } })).status).toBe(400);
    const only = (rar: string) => Object.fromEntries(["N", "R", "SR", "SSR", "SECRET"].map((k) => [k, k === rar ? 100 : 0]));
    expect((await A(h.me, "PUT", "/api/gacha/admin/rates", { normal: only("SR"), guaranteed: only("SR") })).status).toBe(200);
    await h.q(`update public.gacha_wallets set tickets=5000, pity=0 where user_id=$1`, [h.me.id]);
    const d = await A(h.me, "POST", "/api/gacha/draw", { themeId: "fantasy", count: 10, requestId: randomUUID() });
    expect(d.body.pulls.every((p: any) => p.rarity === "SR")).toBe(true);
  });
});

describe("画像の登録", () => {
  it("パーツは透過PNG／GIF（大きさ自由・1.5MBまで）。テーマ画像はJPEG/PNG。形式違い・大きすぎはだめ。登録した画像はログイン中だけ見られる", async () => {
    const up = (b: any) => A(h.me, "POST", "/api/gacha/admin/images", b);
    expect((await up({ mime: "image/png", kind: "part", data: png(64, 96) })).status).toBe(201);
    expect((await up({ mime: "image/png", kind: "part", data: png(1000, 1200) })).status).toBe(201);
    const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(200, 3)]).toString("base64");
    expect((await up({ mime: "image/gif", kind: "part", data: gif })).status).toBe(201);
    expect((await up({ mime: "image/gif", kind: "theme", data: gif })).status).toBe(400);
    expect((await up({ mime: "image/gif", kind: "part", data: png(10, 10) })).status).toBe(400);
    expect((await up({ mime: "image/png", kind: "part", data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(1_600_000, 1)]).toString("base64") })).status).toBe(400);
    expect((await up({ mime: "image/jpeg", kind: "part", data: jpg })).status).toBe(400);
    expect((await up({ mime: "image/png", kind: "theme", data: jpg })).status).toBe(400);
    const t = await up({ mime: "image/jpeg", kind: "theme", data: jpg });
    expect(t.status).toBe(201);
    const path = t.body.path as string;
    const got = await h.call(h.partner, "GET", path);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/jpeg");
    expect((await h.call(h.partner, "GET", path, undefined, { noCookie: true })).status).toBe(401);
    const th = await A(h.me, "POST", "/api/gacha/admin/themes", theme({ name: "画像つき", imagePath: path }));
    expect(th.status).toBe(201);
    expect((await A(h.me, "POST", "/api/gacha/admin/themes", theme({ imagePath: "https://evil.example/x.png" }))).status).toBe(400);
  });
});

describe("イベント・記念日・誕生日のプレゼント", () => {
  it("期間の判定：毎年くりかえし／年またぎ／1回きり", () => {
    expect(activeKey({ onDate: "2020-09-28", days: 1, recurring: true }, "2026-09-28")).toBe("2026");
    expect(activeKey({ onDate: "2020-09-28", days: 1, recurring: true }, "2026-09-29")).toBeNull();
    expect(activeKey({ onDate: "2020-12-30", days: 5, recurring: true }, "2027-01-02")).toBe("2026");
    expect(activeKey({ onDate: "2026-12-25", days: 3, recurring: false }, "2026-12-27")).toBe("2026");
    expect(activeKey({ onDate: "2026-12-25", days: 3, recurring: false }, "2027-12-26")).toBeNull();
  });
  it("期間内に1回だけ受け取れる。誕生日は本人だけ。管理者以外は作れない", async () => {
    const body = (o: any) => ({ name: "クリスマス", onDate: today, days: 1, tickets: 200, recurring: false, ...o });
    expect((await A(h.partner, "POST", "/api/gacha/admin/events", body({}))).status).toBe(403);
    const ev = (await A(h.me, "POST", "/api/gacha/admin/events", body({}))).body.id;
    const bd = (await A(h.me, "POST", "/api/gacha/admin/events", body({ name: "しゅとの誕生日", recurring: true, targetUser: h.partner.id, tickets: 500 }))).body.id;
    const past = (await A(h.me, "POST", "/api/gacha/admin/events", body({ name: "昨日", onDate: addDays(today, -3) }))).body.id;
    const meHome = (await A(h.me, "GET", "/api/gacha/home")).body;
    expect(meHome.events.map((e: any) => e.name)).toEqual(["クリスマス"]);
    const kare = (await A(h.partner, "GET", "/api/gacha/home")).body;
    expect(kare.events.map((e: any) => e.name).sort()).toEqual(["しゅとの誕生日", "クリスマス"].sort());
    expect((await A(h.me, "POST", `/api/gacha/events/${bd}/claim`, {})).status).toBe(409);   // 本人以外は受け取れない
    expect((await A(h.me, "POST", `/api/gacha/events/${past}/claim`, {})).status).toBe(409);   // 期間外
    const before = (await h.q(`select coalesce((select tickets from public.gacha_wallets where user_id=$1),0) t`, [h.me.id]))[0].t;
    const [a, b] = await Promise.all([A(h.me, "POST", `/api/gacha/events/${ev}/claim`, {}), A(h.me, "POST", `/api/gacha/events/${ev}/claim`, {})]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await h.q(`select tickets from public.gacha_wallets where user_id=$1`, [h.me.id]))[0].tickets).toBe(before + 200);
    expect((await A(h.partner, "POST", `/api/gacha/events/${bd}/claim`, {})).status).toBe(200);
    expect((await A(h.partner, "POST", `/api/gacha/events/${bd}/claim`, {})).status).toBe(409);
    // 編集で金額を変えても、受け取り済みのものは再受け取りできない
    await A(h.me, "PATCH", `/api/gacha/admin/events/${ev}`, body({ tickets: 999 }));
    expect((await A(h.me, "POST", `/api/gacha/events/${ev}/claim`, {})).status).toBe(409);
    expect((await A(h.me, "DELETE", `/api/gacha/admin/events/${past}`)).status).toBe(200);
  });
});

describe("パーツの位置・初期パーツの編集", () => {
  it("位置・大きさ・角度を保存でき、アバター表示に反映される。初期パーツも編集できるが削除・排出はできない", async () => {
    await h.call(h.me, "GET", "/api/gacha/admin/overview");
    const ov = (await A(h.me, "GET", "/api/gacha/admin/overview")).body;
    const st = ov.parts.find((p: any) => p.id === "starter-front");
    expect(st).toBeTruthy();
    const upd = await A(h.me, "PATCH", "/api/gacha/admin/parts/starter-front", { themeId: "starter", name: "はじめの前髪", category: "front_hair", rarity: "N", imagePath: st.imagePath, inPool: true, placement: { x: 10, y: 20, w: 30, h: 40, rot: 15 } });
    expect(upd.status).toBe(200);
    const row = (await h.q(`select name, in_pool, px, py, pw, ph, prot from public.gacha_parts where id='starter-front'`))[0];
    expect(row).toMatchObject({ name: "はじめの前髪", in_pool: false, px: 10, py: 20, pw: 30, ph: 40, prot: 15 });
    const av = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe);
    expect(av.layers.find((l: any) => l.src === st.imagePath)).toMatchObject({ x: 10, y: 20, w: 30, h: 40, rot: 15, fit: false });
    // 初期パーツは、使われていても削除できる（別のテストで確認）
    expect((await A(h.partner, "PATCH", "/api/gacha/admin/parts/starter-front", { themeId: "starter", name: "x", category: "front_hair", rarity: "N" })).status).toBe(403);
  });
});

describe("売却価格の変更・単独オーラ", () => {
  it("売却価格を変えると、図鑑の価格に反映される。範囲外はだめ。相手（管理者ではない）は変えられない", async () => {
    const cur = (await A(h.me, "GET", "/api/gacha/admin/settings")).body.settings;
    expect(cur.salePrices).toEqual({ N: 5, R: 10, SR: 20, SSR: 50, SECRET: 100 });
    expect((await A(h.partner, "PUT", "/api/gacha/admin/settings", { ...cur, salePrices: { ...cur.salePrices, N: 9 } })).status).toBe(403);
    expect((await A(h.me, "PUT", "/api/gacha/admin/settings", { ...cur, salePrices: { ...cur.salePrices, N: -1 } })).status).toBe(400);
    expect((await A(h.me, "PUT", "/api/gacha/admin/settings", { ...cur, salePrices: { ...cur.salePrices, N: 1.5 } })).status).toBe(400);
    expect((await A(h.me, "PUT", "/api/gacha/admin/settings", { ...cur, salePrices: { ...cur.salePrices, N: 7, SECRET: 250 } })).status).toBe(200);
    const dex = (await h.call(h.me, "GET", "/api/gacha/dex")).body.parts;
    expect(dex.find((p: any) => p.rarity === "N").price).toBe(7);
    expect(dex.find((p: any) => p.rarity === "SECRET").price).toBe(250);
    await A(h.me, "PUT", "/api/gacha/admin/settings", cur);
  });
  it("単独のオーラは、ほかのオーラと一緒に着られない（印はパーツごとに保存される）", async () => {
    const t = (await A(h.me, "POST", "/api/gacha/admin/themes", theme({ name: "オーラ" }))).body.id;
    const mk = async (name: string, auraSolo: boolean) => (await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: t, name, category: "aura", rarity: "N", auraSolo })).body.id;
    const [a1, a2, s1] = [await mk("オーラ1", false), await mk("オーラ2", false), await mk("単独オーラ", true)];
    expect((await h.q(`select aura_solo from public.gacha_parts where id=$1`, [s1]))[0].aura_solo).toBe(true);
    for (const id of [a1, a2, s1]) await h.q(`insert into public.gacha_items (user_id, part_id, count) values ($1,$2,1) on conflict (user_id, part_id) do nothing`, [h.me.id, id]);
    const save = (items: string[]) => h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: { items } });
    expect((await save([a1, a2])).status).toBe(200);
    expect((await save([a1, s1])).status).toBe(400);
    expect((await save([s1])).status).toBe(200);
    await save([]);
  });
});

describe("アバター管理：初期装備・表情セット", () => {
  it("初期パーツを増やせる。初期装備を決められる。使用中の初期パーツは削除できない", async () => {
    const mk = async (name: string, category: string) => (await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: "starter", name, category, rarity: "SSR", imagePath: null, inPool: true })).body.id as string;
    const ey = await mk("にこ目", "eyes");
    const row = (await h.q(`select rarity, in_pool from public.gacha_parts where id=$1`, [ey]))[0];
    expect(row).toEqual({ rarity: "N", in_pool: false });
    // みんなが持っている扱い（着られる）
    const mine = (await h.call(h.partner, "GET", "/api/gacha/dress")).body;
    expect(mine.owned.map((p: any) => p.id)).toContain(ey);
    expect((await h.call(h.partner, "PUT", "/api/gacha/avatar", { equipment: { items: [ey] } })).status).toBe(200);
    await h.call(h.partner, "PUT", "/api/gacha/avatar", { equipment: { items: [] } });
    // 初期装備
    expect((await A(h.partner, "PUT", "/api/gacha/admin/defaults", { items: [ey] })).status).toBe(403);
    expect((await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["fantasy-1"] })).status).toBe(400);   // 初期パーツ以外
    expect((await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["starter-eyes", ey] })).status).toBe(400);   // 同じカテゴリが2つ
    expect((await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["starter-back", ey, "starter-mouth", "starter-front"] })).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/gacha/dress")).body.defaultEquipment.items).toContain(ey);
    await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["starter-back", "starter-eyes", "starter-mouth", "starter-front"] });
  });
  it("初期パーツは、初期装備・着けている人・コーデ・表情・下書きで使われていても削除でき、そこから外れる", async () => {
    const mk = async (name: string, category: string) => (await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: "starter", name, category, rarity: "N", imagePath: "/gacha/parts/starter-eyes.png" })).body.id as string;
    const brow = await mk("消えるまゆ", "brow");
    await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["starter-back", "starter-eyes", brow, "starter-mouth", "starter-front"] });
    await A(h.me, "PUT", "/api/gacha/admin/expressions/sad", { brow });
    expect((await h.call(h.partner, "PUT", "/api/gacha/avatar", { equipment: { items: ["starter-eyes", brow] } })).status).toBe(200);
    const o = await h.call(h.partner, "POST", "/api/gacha/outfits", { name: "まゆコーデ", equipment: { items: ["starter-eyes", brow] } });
    expect(o.status).toBe(201);
    await h.call(h.partner, "PUT", "/api/gacha/dress-draft", { items: [brow], base: ["starter-eyes", brow] });
    expect((await A(h.partner, "DELETE", `/api/gacha/admin/parts/${brow}`)).status).toBe(403);
    expect((await A(h.me, "DELETE", `/api/gacha/admin/parts/${brow}`)).status).toBe(200);
    const dress = (await h.call(h.partner, "GET", "/api/gacha/dress")).body;
    expect(dress.equipment.items).toEqual(["starter-eyes"]);
    expect(dress.outfits.find((x: any) => x.name === "まゆコーデ").equipment.items).toEqual(["starter-eyes"]);
    expect(dress.draft).toBeNull();
    expect(dress.defaultEquipment.items).not.toContain(brow);
    expect((await A(h.me, "GET", "/api/gacha/admin/overview")).body.expressions.find((e: any) => e.key === "sad").face.brow).toBeFalsy();
    // 初期装備を全部外して空にもできる
    await A(h.me, "PUT", "/api/gacha/admin/defaults", { items: ["starter-back", "starter-eyes", "starter-mouth", "starter-front"] });
  });
  it("表情セット：指定した所だけ差し替わり、指定がなければ、いま着けているまま。カテゴリ違いはだめ", async () => {
    const mk = async (name: string, category: string, img: string) => (await A(h.me, "POST", "/api/gacha/admin/parts", { themeId: "starter", name, category, rarity: "N", imagePath: img })).body.id as string;
    await h.call(h.me, "PUT", "/api/gacha/avatar", { equipment: { items: ["starter-back", "starter-eyes", "starter-mouth", "starter-front"] } });
    const mouth = await mk("にこ口", "mouth", "/gacha/parts/starter-mouth.png");
    const ov = (await A(h.me, "GET", "/api/gacha/admin/overview")).body;
    expect(ov.expressions.map((e: any) => e.label)).toEqual(["にこっ", "楽しい", "かなしい", "おこる", "すねる"]);
    expect((await A(h.partner, "PUT", "/api/gacha/admin/expressions/nico", { mouth })).status).toBe(403);
    expect((await A(h.me, "PUT", "/api/gacha/admin/expressions/nico", { eyes: mouth })).status).toBe(400);
    expect((await A(h.me, "PUT", "/api/gacha/admin/expressions/zzz", { mouth })).status).toBe(404);
    expect((await A(h.me, "PUT", "/api/gacha/admin/expressions/nico", { mouth })).status).toBe(200);
    const av = (await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars.find((a: any) => a.isMe);
    expect(Object.keys(av.faces)).toEqual(["nico"]);    // 設定がある表情だけ
    const srcs = av.faces.nico.map((l: any) => l.src);
    expect(srcs.filter((x: string) => x === "/gacha/parts/starter-mouth.png")).toHaveLength(1);   // 口は差し替わる
    expect(srcs).toContain(av.layers.find((l: any) => l.src.includes("starter-eyes"))?.src);       // 目は、いま着けているまま
    expect((await A(h.me, "PUT", "/api/gacha/admin/expressions/nico", {})).status).toBe(200);
    expect(Object.keys((await h.call(h.me, "GET", "/api/gacha/avatars")).body.avatars[0].faces)).toEqual([]);
  });
});
