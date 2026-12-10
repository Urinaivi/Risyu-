import { query, type Tx } from "../db";
import { getEnv } from "../env";
import { hmacHex, newToken, sha256Hex } from "./codes";

export const IDLE_DAYS = 30;
export const ABSOLUTE_DAYS = 90;

export type AuthUser = { id: string; nickname: string; role: "admin" | "member" };
export type AuthSession = { user: AuthUser; tokenHash: string };

export function cookieName(): string {
  // __Host- 付きは Secure 必須。本番（https）だけで使い、ローカルの http では付けない。
  return getEnv().isProduction ? "__Host-risyu_session" : "risyu_session";
}

export function buildSessionCookie(token: string): string {
  const parts = [
    `${cookieName()}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${ABSOLUTE_DAYS * 86400}`,
  ];
  if (getEnv().isProduction) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearCookie(): string {
  const parts = [`${cookieName()}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (getEnv().isProduction) parts.push("Secure");
  return parts.join("; ");
}

export function readSessionToken(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  const name = cookieName();
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      const value = part.slice(idx + 1).trim();
      return /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : null;
    }
  }
  return null;
}

export async function createSession(tx: Tx, userId: string): Promise<string> {
  const token = newToken();
  await tx.query(
    `insert into public.sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3::int))`,
    [sha256Hex(token), userId, ABSOLUTE_DAYS],
  );
  return token;
}

export async function findSession(token: string): Promise<AuthSession | null> {
  const tokenHash = sha256Hex(token);
  const rows = await query<{ id: string; nickname: string; role: "admin" | "member" }>(
    `update public.sessions s
        set last_seen_at = case when s.last_seen_at < now() - interval '1 minute' then now() else s.last_seen_at end
       from public.users u
      where s.token_hash = $1
        and u.id = s.user_id
        and s.expires_at > now()
        and s.last_seen_at > now() - make_interval(days => $2::int)
      returning u.id, u.nickname, u.role`,
    [tokenHash, IDLE_DAYS],
  );
  const u = rows[0];
  return u ? { user: { id: u.id, nickname: u.nickname, role: u.role }, tokenHash } : null;
}

export async function deleteSession(token: string): Promise<void> {
  await query(`delete from public.sessions where token_hash = $1`, [sha256Hex(token)]);
}

export async function purgeExpiredSessions(): Promise<void> {
  await query(
    `delete from public.sessions
      where expires_at < now() or last_seen_at < now() - make_interval(days => $1::int)`,
    [IDLE_DAYS],
  );
}

export function csrfTokenFor(tokenHash: string): string {
  return hmacHex(getEnv().appSecret, "csrf", tokenHash);
}
