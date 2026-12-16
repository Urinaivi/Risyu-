import { z } from "zod";
import { ApiError } from "../errors";
import { api, json, readJson, requireSession } from "../http";
import * as av from "../gacha/avatar";
import * as g from "../gacha/service";

const Count = z.object({
  themeId: z.string().min(1).max(40),
  count: z.number().int(),
  requestId: z.string().uuid({ error: "リクエストの形式が正しくありません" }),
});

export const gachaHomeHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await g.getHome(s.user.id));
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
  const b = await readJson(req, z.object({ quest: z.enum(["points", "draw", "write"]) }));
  return json(await g.claimQuest(s.user.id, b.quest));
});

// ---- 管理（りな） ----
const SettingsBody = z.object({
  loginBase: z.number().int().min(0).max(100000),
  loginStep: z.number().int().min(0).max(100000),
  loginStepMax: z.number().int().min(0).max(365),
  milestones: z.record(z.string(), z.number().int()),
  questReward: z.number().int().min(0).max(100000),
  questAllBonus: z.number().int().min(0).max(100000),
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
const Eq = z.object({ slots: z.record(z.string(), z.string()).default({}), acc: z.array(z.string()).max(20).default([]) });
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
  const b = await readJson(req, z.object({ ids: z.array(z.string().uuid()).max(10) }));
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

export const gachaExchangeListHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await av.getExchange(s.user.id));
});
export const gachaExchangeCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ give: z.string().min(1).max(60), want: z.string().min(1).max(60) }));
  return json({ id: await av.requestExchange(s.user.id, b.give, b.want) }, 201);
});
export const gachaExchangeActionHandler = (action: "accept" | "decline" | "cancel") => api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const id = (await ctx.params).id;
  await ({ accept: av.acceptExchange, decline: av.declineExchange, cancel: av.cancelExchange }[action])(s.user.id, id);
  return json({ ok: true });
});
