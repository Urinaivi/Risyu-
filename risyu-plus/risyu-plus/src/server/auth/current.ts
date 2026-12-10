import { cookies } from "next/headers";
import { csrfTokenFor, cookieName, findSession, type AuthUser } from "./session";

/** サーバー側ページ用：今ログインしている人（いなければ null）と CSRF トークン */
export async function getCurrentUser(): Promise<{ user: AuthUser; csrfToken: string } | null> {
  const jar = await cookies();
  const token = jar.get(cookieName())?.value;
  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const session = await findSession(token);
  return session ? { user: session.user, csrfToken: csrfTokenFor(session.tokenHash) } : null;
}
