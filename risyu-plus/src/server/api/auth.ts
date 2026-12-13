import { z } from "zod";
import { notifyLogin } from "../push/service";
import {
  createInvite,
  getInviteInfo,
  getStatus,
  joinWithInvite,
  login,
  recoverWithKey,
  revokeInvite,
  rotateRecoveryKey,
  setupAdmin,
} from "../auth/service";
import {
  buildClearCookie,
  buildSessionCookie,
  csrfTokenFor,
  deleteSession,
  readSessionToken,
} from "../auth/session";
import { sha256Hex } from "../auth/codes";
import { api, assertSameOrigin, clientIp, json, readJson, requireSession } from "../http";

const nickname = z
  .string({ error: "ニックネームを入力してください" })
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, "ニックネームを入力してください")
      .max(20, "ニックネームは20文字以内にしてください")
      .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "ニックネームに使えない文字が含まれています"),
  );
const password = z.string({ error: "パスワードを入力してください" }).min(1, "パスワードを入力してください").max(1000);
const code = z.string({ error: "コードを入力してください" }).min(1, "コードを入力してください").max(100);

function authedBody(
  result: { user: { id: string; nickname: string; role: string }; sessionToken: string },
  extra: Record<string, unknown> = {},
  status = 200,
): Response {
  return json(
    { user: result.user, csrfToken: csrfTokenFor(sha256Hex(result.sessionToken)), ...extra },
    status,
    [buildSessionCookie(result.sessionToken)],
  );
}

export const statusHandler = api(async () => json(await getStatus()));

export const setupHandler = api(async (req) => {
  assertSameOrigin(req);
  const body = await readJson(req, z.object({ setupKey: code, nickname, password }));
  const result = await setupAdmin(body, clientIp(req));
  return authedBody(result, { recoveryKey: result.recoveryKey }, 201);
});

export const joinHandler = api(async (req) => {
  assertSameOrigin(req);
  const body = await readJson(req, z.object({ inviteCode: code, nickname, password }));
  return authedBody(await joinWithInvite(body, clientIp(req)), {}, 201);
});

export const loginHandler = api(async (req) => {
  assertSameOrigin(req);
  const body = await readJson(req, z.object({ nickname, password }));
  const result = await login(body, clientIp(req));
  await notifyLogin(result.user);
  return authedBody(result);
});

export const recoverHandler = api(async (req) => {
  assertSameOrigin(req);
  const body = await readJson(req, z.object({ recoveryKey: code, nickname, newPassword: password }));
  const { newRecoveryKey } = await recoverWithKey(body, clientIp(req));
  return json({ ok: true, newRecoveryKey }, 200, [buildClearCookie()]);
});

export const logoutHandler = api(async (req) => {
  assertSameOrigin(req);
  const token = readSessionToken(req);
  if (token) await deleteSession(token);
  return json({ ok: true }, 200, [buildClearCookie()]);
});

export const meHandler = api(async (req) => {
  const s = await requireSession(req);
  return json({ user: s.user, csrfToken: s.csrfToken });
});

export const inviteInfoHandler = api(async (req) => {
  await requireSession(req, { admin: true });
  return json(await getInviteInfo());
});

export const inviteCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, admin: true });
  const body = await readJson(req, z.object({ password }));
  return json(await createInvite(s.user, body.password), 201);
});

export const inviteRevokeHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, admin: true });
  await revokeInvite(s.user);
  return json({ ok: true });
});

export const recoveryRotateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, admin: true });
  const body = await readJson(req, z.object({ password }));
  return json(await rotateRecoveryKey(s.user, body.password));
});
