import { z } from "zod";
import { ApiError } from "../errors";
import { api, json, readJson, requireSession } from "../http";
import * as av from "../gacha/avatar";
import * as tr from "../gacha/trade";
import * as ad from "../gacha/admin";
import { query } from "../db";
import * as g from "../gacha/service";
import * as mg from "../gacha/minigame";
import * as ba from "../gacha/barista";
import * as mj from "../gacha/mahjong";
import * as bd from "../gacha/barista-data";
import * as bg from "../gacha/badges";
import { PERSONA_IDS } from "../../lib/gacha/barista-persona";
import { CATEGORIES, TASTE_KEYS, type Category } from "../../lib/gacha/barista";

const Count = z.object({
  themeId: z.string().min(1).max(40),
  count: z.number().int(),
  requestId: z.string().uuid({ error: "リクエストの形式が正しくありません" }),
});

export const gachaHomeHandler = api(async (req) => {
  const s = await requireSession(req);
  const [home, events] = await Promise.all([g.getHome(s.user.id), ad.availableEvents({ query }, s.user.id)]);
  return json({ ...home, events, isAdmin: s.user.role === "admin" });
});

export const gachaLoginHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  return json(await g.claimLogin(s.user.id));
});

export const gachaDrawHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, Count);
  return json(await g.draw(s.user.id, b.themeId, b.count, b.requestId));
});

export const gachaHistoryHandler = api(async (req) => {
  const s = await requireSession(req);
  return json({ history: await g.history(s.user.id) });
});

export const gachaLedgerHandler = api(async (req) => {
  const s = await requireSession(req);
  return json({ ledger: await g.ledger(s.user.id) });
});

export const gachaQuestClaimHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ quest: z.string().min(1).max(40) }));
  return json(await g.claimQuest(s.user.id, b.quest));
});

// ---- 管理（りな） ----
const SettingsBody = z.object({
  loginBase: z.number().int().min(0).max(100000),
  loginStep: z.number().int().min(0).max(100000),
  questReward: z.number().int().min(0).max(100000),
  questAllBonus: z.number().int().min(0).max(100000),
  salePrices: z.object({ N: z.number().int().min(0).max(100000), R: z.number().int().min(0).max(100000), SR: z.number().int().min(0).max(100000), SSR: z.number().int().min(0).max(100000), SECRET: z.number().int().min(0).max(100000) }),
});
export const gachaSettingsGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ settings: await g.getSettings() });
});
export const gachaSettingsPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ settings: await g.putSettings(await readJson(req, SettingsBody)) });
});
export const gachaAdminGrantHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, admin: true });
  const b = await readJson(req, z.object({ userId: z.string().uuid().optional(), delta: z.number().int() }));
  return json({ balance: await g.adminGrant(b.userId ?? s.user.id, b.delta) });
});

// ---------- アバター・着せ替え・図鑑・アルバム・交換 ----------
type IdCtx = { params: Promise<{ id: string }> };
const Eq = z.object({ items: z.array(z.string().max(60)).max(40).default([]), slots: z.record(z.string(), z.string()).optional(), acc: z.array(z.string()).max(20).optional() });
const Name = z.string().transform((v) => v.trim()).pipe(z.string().min(1, "名前を入力してください").max(20, "名前は20文字以内にしてください"));

export const gachaAvatarsHandler = api(async (req) => {
  const s = await requireSession(req);
  const [a, ex, secrets] = await Promise.all([av.getAvatars(s.user.id), av.incomingExchangeCount(s.user.id), av.recentSecrets()]);
  return json({ ...a, incomingExchanges: ex, secrets });
});
export const gachaDressHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await av.getDress(s.user.id));
});
export const gachaAvatarSaveHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    equipment: Eq.optional(),
    name: z.string().max(12, "アバターの名前は12文字以内にしてください").nullable().optional(),
  }));
  return json(await av.saveAvatar(s.user.id, b));
});
export const gachaDraftHandler = (method: "PUT" | "DELETE") => api(async (req) => {
  const s = await requireSession(req, { write: true });
  if (method === "PUT") {
    const b = await readJson(req, z.object({ items: z.array(z.string().max(60)).max(40), base: z.array(z.string().max(60)).max(40) }));
    await av.putDraft(s.user.id, b.items, b.base);
  } else await av.clearDraft(s.user.id);
  return json({ ok: true });
});
export const gachaOutfitCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ name: Name, equipment: Eq }));
  return json({ outfit: await av.addOutfit(s.user.id, b.name, b.equipment) }, 201);
});
export const gachaOutfitPatchHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ name: Name }));
  await av.renameOutfit(s.user.id, (await ctx.params).id, b.name);
  return json({ ok: true });
});
export const gachaOutfitDeleteHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await av.deleteOutfit(s.user.id, (await ctx.params).id);
  return json({ ok: true });
});
export const gachaOutfitReorderHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ ids: z.array(z.string().uuid()).max(500) }));
  await av.reorderOutfits(s.user.id, b.ids);
  return json({ ok: true });
});
export const gachaDexHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await av.getDex(s.user.id));
});

const ALBUM_MAX = 600_000;
export const gachaAlbumListHandler = api(async (req) => {
  const s = await requireSession(req);
  return json({ albums: await av.listAlbums(s.user.id) });
});
export const gachaAlbumCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    mime: z.enum(["image/jpeg", "image/png"]),
    data: z.string().min(100).max(ALBUM_MAX).regex(/^[A-Za-z0-9+/]+={0,2}$/, "画像の形式が正しくありません"),
    meta: z.object({ themeName: z.string().max(40), count: z.number().int().min(1).max(10), at: z.string().max(40) }),
  }), ALBUM_MAX + 2000);
  const head = Buffer.from(b.data.slice(0, 16), "base64");
  const okMagic = b.mime === "image/jpeg" ? head[0] === 0xff && head[1] === 0xd8 : head[0] === 0x89 && head[1] === 0x50;
  if (!okMagic) throw new ApiError("bad_request", "画像の形式が正しくありません");
  return json({ id: await av.addAlbum(s.user.id, b.mime, b.data, b.meta) }, 201);
});
export const gachaAlbumGetHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req);
  const a = await av.loadAlbum(s.user.id, (await ctx.params).id);   // 本人のものしか取り出せない
  return new Response(Buffer.from(a.data, "base64"), { headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
});
export const gachaAlbumDeleteHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await av.deleteAlbum(s.user.id, (await ctx.params).id);
  return json({ ok: true });
});

const Lines = z.array(z.object({ partId: z.string().min(1).max(60), qty: z.number().int().min(1).max(99) })).min(1).max(12);
export const gachaExchangeListHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await tr.getExchange(s.user.id));
});
export const gachaExchangeCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ give: Lines, want: Lines }));
  return json({ id: await tr.requestExchange(s.user.id, b.give, b.want) }, 201);
});
export const gachaExchangeActionHandler = (action: "accept" | "decline" | "cancel") => api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const id = (await ctx.params).id;
  await ({ accept: tr.acceptExchange, decline: tr.declineExchange, cancel: tr.cancelExchange }[action])(s.user.id, id);
  return json({ ok: true });
});
export const gachaSellHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ items: z.array(z.object({ partId: z.string().min(1).max(60), qty: z.number().int().min(1).max(99) })).min(1).max(60), dryRun: z.boolean().optional(), requestId: z.string().uuid().optional() }));
  return json(await tr.sellItems(s.user.id, b.items, { dryRun: b.dryRun, batchId: b.requestId }));
});
export const gachaSalesHandler = api(async (req) => {
  const s = await requireSession(req);
  return json({ sales: await tr.saleHistory(s.user.id) });
});

// ---------- 管理（りなだけ）：テーマ・パーツ・確率・イベント・画像 ----------
const Rarity = z.enum(["N", "R", "SR", "SSR", "SECRET"]);
const Cat = z.enum(["back_hair", "front_hair", "eyes", "mouth", "cheek", "top", "bottom", "onepiece", "shoes", "acc", "brow", "aura"]);
const ImgPath = z.string().max(300).nullable().optional();
const Txt = (what: string, max: number) => z.string({ error: `${what}を入力してください` }).transform((v) => v.trim()).pipe(z.string().min(1, `${what}を入力してください`).max(max, `${what}は${max}文字以内にしてください`));
const ThemeBody = z.object({
  name: Txt("テーマ名", 40), description: z.string().max(200).nullable().optional(), kind: z.enum(["event", "permanent"]),
  imagePath: ImgPath, startsAt: z.string().min(8).max(40), endsAt: z.string().max(40).nullable().optional(),
  sortOrder: z.number().int().min(-1000).max(1000).optional(), published: z.boolean().optional(),
});
const PartBody = z.object({ themeId: z.string().min(1).max(40), name: Txt("パーツ名", 40), description: z.string().max(200).nullable().optional(), category: Cat, rarity: Rarity, imagePath: ImgPath, inPool: z.boolean().optional(), auraSolo: z.boolean().optional(),
  placement: z.object({ x: z.number().int().min(-400).max(600), y: z.number().int().min(-400).max(600), w: z.number().int().min(1).max(800), h: z.number().int().min(1).max(800), rot: z.number().int().min(-360).max(360) }).nullable().optional() });
const RateTable = z.object({ N: z.number(), R: z.number(), SR: z.number(), SSR: z.number(), SECRET: z.number() });
const EventBody = z.object({
  name: Txt("イベント名", 30), onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付を入力してください"), days: z.number().int().min(1).max(31),
  tickets: z.number().int().min(1).max(1_000_000), recurring: z.boolean(), targetUser: z.string().uuid().nullable().optional(), enabled: z.boolean().optional(),
});

export const gachaAdminOverviewHandler = api(async (req) => { await requireSession(req, { admin: true }); return json(await ad.adminOverview()); });
export const gachaAdminThemeCreateHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ id: await ad.createTheme(await readJson(req, ThemeBody)) }, 201);
});
export const gachaAdminThemeHandler = (method: "PATCH" | "DELETE") => api<IdCtx>(async (req, ctx) => {
  await requireSession(req, { write: true, admin: true });
  const id = (await ctx.params).id;
  if (method === "PATCH") await ad.updateTheme(id, await readJson(req, ThemeBody)); else await ad.deleteTheme(id);
  return json({ ok: true });
});
export const gachaAdminPartCreateHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ id: await ad.createPart(await readJson(req, PartBody)) }, 201);
});
export const gachaAdminPartHandler = (method: "PATCH" | "DELETE") => api<IdCtx>(async (req, ctx) => {
  await requireSession(req, { write: true, admin: true });
  const id = (await ctx.params).id;
  if (method === "PATCH") { const { themeId: _t, ...rest } = await readJson(req, PartBody); void _t; await ad.updatePart(id, rest); } else await ad.deletePart(id);
  return json({ ok: true });
});
export const gachaAdminRatesHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  await ad.putRates(await readJson(req, z.object({ normal: RateTable, guaranteed: RateTable, pity: RateTable.optional() })));
  return json({ ok: true });
});
export const gachaAdminEventCreateHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ id: await ad.createEvent(await readJson(req, EventBody)) }, 201);
});
export const gachaAdminEventHandler = (method: "PATCH" | "DELETE") => api<IdCtx>(async (req, ctx) => {
  await requireSession(req, { write: true, admin: true });
  const id = (await ctx.params).id;
  if (method === "PATCH") await ad.updateEvent(id, await readJson(req, EventBody)); else await ad.deleteEvent(id);
  return json({ ok: true });
});
export const gachaAdminImageUploadHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  const b = await readJson(req, z.object({ mime: z.enum(["image/jpeg", "image/png", "image/gif"]), kind: z.enum(["part", "theme"]), data: z.string().min(100).max(2_100_000).regex(/^[A-Za-z0-9+/]+={0,2}$/) }), 2_101_000);
  return json({ path: await ad.saveImage(b.mime, b.data, b.kind) }, 201);
});
export const gachaImageGetHandler = api<IdCtx>(async (req, ctx) => {
  await requireSession(req);
  const a = await ad.loadImage((await ctx.params).id);
  return new Response(Buffer.from(a.data, "base64"), { headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
});
const QuestBody = z.object({ label: z.string().trim().min(1).max(60), kind: z.enum(["points", "draw", "write", "money", "stroke", "wish", "dress", "outfit", "exchange", "unpaid"]), reward: z.number().int().min(0).max(100000).nullable().optional(), enabled: z.boolean().optional() });
export const gachaAdminQuestCreateHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ id: await ad.createQuestDef(await readJson(req, QuestBody)) }, 201);
});
export const gachaAdminQuestHandler = (method: "PATCH" | "DELETE") => api<IdCtx>(async (req, ctx) => {
  await requireSession(req, { write: true, admin: true });
  const id = (await ctx.params).id;
  if (method === "PATCH") await ad.updateQuestDef(id, await readJson(req, QuestBody)); else await ad.deleteQuestDef(id);
  return json({ ok: true });
});

export const gachaEventClaimHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  return json(await ad.claimEvent(s.user.id, (await ctx.params).id));
});

export const gachaStrokesHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ strokes: z.number().int().min(1).max(100) }));
  return json(await g.addStrokes(s.user.id, b.strokes));
});
export const gachaRescueHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ strokes: z.number().int().min(1).max(100) }));
  return json(await g.addRescueStrokes(s.user.id, b.strokes));
});

export const gachaAdminDefaultsHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  await ad.putDefaultItems((await readJson(req, z.object({ items: z.array(z.string().max(60)).max(40) }))).items);
  return json({ ok: true });
});
export const gachaAdminExpressionHandler = api<{ params: Promise<{ key: string }> }>(async (req, ctx) => {
  await requireSession(req, { write: true, admin: true });
  const key = (await ctx.params).key;
  const id = z.string().max(60).nullable().optional();
  await ad.putExpression(key, await readJson(req, z.object({ eyes: id, brow: id, cheek: id, mouth: id })));
  return json({ ok: true });
});

// ---- ミニゲーム ----
export const gachaMiniStateHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await mg.getState(s.user.id));
});
export const gachaMiniStartHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ game: z.enum(["catch", "memory", "timing"], { error: "ゲームの種類が正しくありません" }) }));
  return json(await mg.startPlay(s.user.id, b.game), 201);
});
export const gachaMiniFinishHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    playId: z.string().uuid({ error: "ゲームの指定が正しくありません" }),
    hits: z.array(z.object({ i: z.number().int().min(0).max(99), cell: z.number().int().min(0).max(99), ms: z.number().min(0).max(20000) })).max(100).optional(),
    taps: z.array(z.number().int().min(0).max(99)).max(100).optional(),
    stops: z.array(z.object({ i: z.number().int().min(0).max(99), ms: z.number().min(0).max(20000) })).max(100).optional(),
  }), 8 * 1024);
  return json(await mg.finishPlay(s.user.id, b.playId, { hits: b.hits, taps: b.taps, stops: b.stops }));
});
const GameCfgBody = z.object({ perTicket: z.number().int().min(1).max(100000), maxTickets: z.number().int().min(0).max(1000) });
export const gachaMiniConfigGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ config: await mg.getConfig() });
});
export const gachaMiniConfigPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  const b = await readJson(req, z.object({ maxPlays: z.number().int().min(1).max(50), winBonus: z.number().int().min(0).max(1000), games: z.object({ catch: GameCfgBody, memory: GameCfgBody, timing: GameCfgBody }) }));
  return json({ config: await mg.putConfig(b) });
});

const MotionBody = z.object({ sway: z.number().int(), gesture: z.number().int(), peek: z.number().int(), walk: z.number().int(), twirl: z.number().int(), dance: z.number().int(), sparkle: z.number().int() });
export const gachaMotionGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ days: await av.getMotionDays() });
});
export const gachaMotionPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ days: await av.putMotionDays(await readJson(req, MotionBody)) });
});

// ---- バリスタEveryday ----
export const gachaBaristaStateHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await ba.getState(s.user.id));
});
export const gachaBaristaStartHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ test: z.boolean().optional() }));
  return json(await ba.startPlay(s.user.id, new Date(), b.test === true), 201);
});
export const gachaBaristaAskHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ playId: z.string().uuid({ error: "接客の指定が正しくありません" }), question: z.string().min(1).max(20) }));
  return json(await ba.ask(s.user.id, b.playId, b.question));
});
const Pct = z.number().min(0).max(100);
export const gachaBaristaFinishHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const id = z.string().min(1).max(30);
  const b = await readJson(req, z.object({
    playId: z.string().uuid({ error: "接客の指定が正しくありません" }),
    drink: z.object({ base: id, bean: id, grind: id, ext: id, milk: id, syrup: id, topping: id, art: id, sugar: z.union([z.literal(0), z.literal(1), z.literal(2)]), extractPos: Pct, milkPos: Pct, temp: Pct }),
    ops: z.object({ grind: Pct, art: Pct, pour: Pct.optional() }),
  }), 4 * 1024);
  return json(await ba.finishPlay(s.user.id, b.playId, b.drink, b.ops));
});
const CfgBody = z.object({
  maxPlays: z.number().int().min(1).max(50), winBonus: z.number().int().min(0).max(1000),
  expAt: z.array(z.number().int().min(0).max(1_000_000)).length(10), baseSalary: z.array(z.number().int().min(0).max(1000)).length(10),
  bonus: z.object({ S: z.number().int().min(0).max(1000), A: z.number().int().min(0).max(1000), B: z.number().int().min(0).max(1000), C: z.number().int().min(0).max(1000), D: z.number().int().min(0).max(1000) }),
});
export const gachaBaristaConfigGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ config: await ba.getConfig() });
});
export const gachaBaristaConfigPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ config: await ba.putConfig(await readJson(req, CfgBody)) });
});

// ---- ふたり麻雀 ----
export const gachaMahjongStateHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await mj.getState(s.user.id));
});
export const gachaMahjongJoinHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  await readJson(req, z.object({}));
  return json(await mj.join(s.user.id));
});
export const gachaMahjongActHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const action = z.union([
    z.object({ type: z.literal("discard"), tile: z.number().int().min(0).max(67), riichi: z.boolean().optional() }),
    z.object({ type: z.enum(["tsumo", "ron", "pass", "next", "abandon", "close"]) }),
  ]);
  const b = await readJson(req, z.object({ gameId: z.string().uuid({ error: "対戦の指定が正しくありません" }), version: z.number().int().min(0), action }), 2 * 1024);
  return json(await mj.act(s.user.id, b));
});
const Bool = z.boolean();
const MjCfgBody = z.object({
  maxGames: z.number().int().min(1).max(50), playTickets: z.number().int().min(0).max(1000), winTickets: z.number().int().min(0).max(1000),
  hands: z.number().int().min(1).max(16), startPoints: z.number().int().min(1000).max(200000), handSize: z.union([z.literal(7), z.literal(10), z.literal(13)]),
  renchan: Bool, riichiStick: z.number().int().min(0).max(10000), tenpaiPay: z.number().int().min(0).max(10000), tobi: Bool, kiriage: Bool, yakumanOn: Bool,
  deadWall: z.number().int().min(2).max(30),
  tiles: z.object({ man: z.enum(["none", "19", "all"]), pin: Bool, sou: Bool, honors: Bool, copies: z.number().int().min(1).max(4), redMan: z.number().int().min(0).max(4), redPin: z.number().int().min(0).max(4), redSou: z.number().int().min(0).max(4) }),
  dora: Bool, uraDora: Bool, redDora: Bool, yaku: z.record(z.string().max(20), Bool),
});
export const gachaMahjongConfigGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ config: await mj.getConfig() });
});
export const gachaMahjongConfigPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  return json({ config: await mj.putConfig(await readJson(req, MjCfgBody, 8 * 1024)) });
});

// ---- バリスタEveryday：お客さんの好みメモ／お客さん・材料の編集（管理者） ----
export const gachaBaristaCustomerHandler = api(async (req) => {
  const s = await requireSession(req);
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[\w-]{1,30}$/.test(id)) throw new ApiError("bad_request", "お客さんの指定が正しくありません");
  return json(await ba.customerNotes(s.user.id, id));
});
export const gachaBaristaCustomerDexHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await ba.customerDex(s.user.id));
});
const Tn = z.number().int().min(0).max(100);
const CustomerBody = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,20}$/).optional(),
  name: z.string().trim().min(1).max(12), emoji: z.string().trim().min(1).max(8),
  sprite: z.number().int().min(0).max(19), persona: z.enum(PERSONA_IDS as [string, ...string[]]), tail: z.string().trim().max(8),
  hello: z.string().trim().min(1).max(60), q: z.string().trim().min(1).max(40), a: z.string().trim().min(1).max(100),
  bye: z.tuple([z.string().trim().min(1).max(60), z.string().trim().min(1).max(60)]),
  base: z.object({ sweet: Tn, bitter: Tn, acid: Tn, body: Tn, aroma: Tn, milk: Tn, temp: Tn }),
});
export const gachaBaristaAdminCustomersGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ customers: await bd.allCustomers() });
});
export const gachaBaristaAdminCustomersPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  const b = await readJson(req, z.union([
    z.object({ op: z.literal("save"), enabled: z.boolean(), customer: CustomerBody }),
    z.object({ op: z.literal("remove"), id: z.string().regex(/^[a-z0-9_]{2,20}$/) }),
  ]), 8 * 1024);
  if (b.op === "remove") await bd.removeCustomer(b.id);
  else {
    const id = b.customer.id ?? bd.newCustomerId();
    await bd.saveCustomer({ ...b.customer, id, persona: b.customer.persona as never }, b.enabled);
  }
  return json({ customers: await bd.allCustomers() });
});
const TasteD = z.object(Object.fromEntries(TASTE_KEYS.map((k) => [k, z.number().int().min(-60).max(60).optional()])) as Record<(typeof TASTE_KEYS)[number], z.ZodOptional<z.ZodNumber>>);
const ItemBody = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,20}$/).optional(), name: z.string().trim().min(1).max(20), emoji: z.string().trim().min(1).max(8),
  rank: z.number().int().min(1).max(10), note: z.string().trim().max(50), d: TasteD, bases: z.array(z.enum(["espresso", "drip", "cold"])).max(3).optional(),
});
export const gachaBaristaAdminItemsGetHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json({ items: await bd.allItems() });
});
export const gachaBaristaAdminItemsPutHandler = api(async (req) => {
  await requireSession(req, { write: true, admin: true });
  const cat = z.enum(CATEGORIES as [Category, ...Category[]]);
  const b = await readJson(req, z.union([
    z.object({ op: z.literal("save"), cat, enabled: z.boolean(), item: ItemBody }),
    z.object({ op: z.literal("remove"), cat, id: z.string().regex(/^[a-z0-9_]{2,20}$/) }),
  ]), 8 * 1024);
  if (b.op === "remove") await bd.removeItem(b.cat, b.id);
  else {
    const id = b.item.id ?? bd.newItemId();
    const { bases, d, ...rest } = b.item;
    const clean = Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v === "number" && v !== 0));
    await bd.saveItem(b.cat, { ...rest, id, d: clean, ...(b.cat === "ext" ? { bases: bases ?? [] } : {}) }, b.enabled);
  }
  return json({ items: await bd.allItems() });
});

/** 赤丸（新着）の数。GETなので、読むだけ。「見た日時」は、端末のCookieから画面が渡してくる */
export const gachaBadgesHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await bg.getBadges(s.user.id, bg.parseSeen(new URL(req.url).searchParams.get("seen"))));
});
