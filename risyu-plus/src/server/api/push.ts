import { z } from "zod";
import { getPushState, sendTest, setPrefs, subscribe, unsubscribe } from "../push/service";
import { api, json, readJson, requireSession } from "../http";

const endpoint = z.string({ error: "通知先が正しくありません" }).max(2048).url("通知先が正しくありません");
const b64 = (max: number) => z.string({ error: "通知の鍵が正しくありません" }).regex(/^[A-Za-z0-9_\-+/=]+$/, "通知の鍵が正しくありません").max(max);

export const pushConfigHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getPushState(s.user));
});
export const pushSubscribeHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ endpoint, keys: z.object({ p256dh: b64(200), auth: b64(100) }) }), 4000);
  await subscribe(s.user, { endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth });
  return json({ ok: true });
});
export const pushUnsubscribeHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ endpoint }), 3000);
  await unsubscribe(s.user, b.endpoint);
  return json({ ok: true });
});
export const pushPrefsHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    letters: z.boolean().optional(), money: z.boolean().optional(), login: z.boolean().optional(), points: z.boolean().optional(),
  }));
  return json({ prefs: await setPrefs(s.user, b) });
});
export const pushTestHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  return json({ sent: await sendTest(s.user) });
});
