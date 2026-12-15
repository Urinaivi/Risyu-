import { z } from "zod";
import { api, json, readJson, requireSession } from "../http";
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
