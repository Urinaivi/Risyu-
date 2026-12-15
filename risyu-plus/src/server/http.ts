import { z } from "zod";
import { csrfTokenFor, findSession, readSessionToken, type AuthSession } from "./auth/session";
import { safeEqual } from "./auth/codes";
import { getEnv } from "./env";
import { ApiError } from "./errors";

const BASE_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function json(data: unknown, status = 200, cookies: string[] = [], extra: Record<string, string> = {}): Response {
  const headers = new Headers({ ...BASE_HEADERS, "Content-Type": "application/json; charset=utf-8", ...extra });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(data), { status, headers });
}

export function clientIp(req: Request): string {
  // Vercel は実際の接続元を x-real-ip / x-forwarded-for に入れる
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (fwd || "unknown").slice(0, 64);
}

/** 他サイトからの書き込み要求を拒否する（Origin の照合） */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) throw new ApiError("forbidden", "リクエスト元を確認できませんでした");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") throw new ApiError("forbidden", "リクエスト元が許可されていません");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError("forbidden", "リクエスト元が許可されていません");
  }
  const configured = getEnv().appOrigin;
  const expected = configured
    ? new URL(configured).host
    : (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host);
  if (originHost !== expected) throw new ApiError("forbidden", "リクエスト元が許可されていません");
}

const MAX_BODY = 10_000;

export async function readJson<S extends z.ZodType>(req: Request, schema: S, maxBody = MAX_BODY): Promise<z.infer<S>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json"))
    throw new ApiError("bad_request", "リクエストの形式が正しくありません");
  const text = await req.text();
  if (text.length > maxBody) throw new ApiError("bad_request", "送信内容が大きすぎます");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError("bad_request", "リクエストの形式が正しくありません");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError("bad_request", parsed.error.issues[0]?.message ?? "入力内容が正しくありません");
  }
  return parsed.data;
}

/** ログイン済みであることを確認する。書き込み系は CSRF トークンも必須。 */
export async function requireSession(
  req: Request,
  opts: { write?: boolean; admin?: boolean; pointsAdmin?: boolean } = {},
): Promise<AuthSession & { csrfToken: string }> {
  if (opts.write) assertSameOrigin(req);
  const token = readSessionToken(req);
  const session = token ? await findSession(token) : null;
  if (!session) throw new ApiError("unauthorized", "ログインが必要です");
  const csrfToken = csrfTokenFor(session.tokenHash);
  if (opts.write) {
    const sent = req.headers.get("x-csrf-token") ?? "";
    if (!safeEqual(sent, csrfToken)) throw new ApiError("forbidden", "画面を読み込み直してから、もう一度お試しください");
  }
  if (opts.admin && session.user.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  // ポイカツの管理者は、Risyuの管理者（りな）ではなく、もう一人（しゅと）
  if (opts.pointsAdmin && session.user.role !== "member") throw new ApiError("forbidden", "この操作はポイカツの管理者だけができます");
  return { ...session, csrfToken };
}

/** 例外を、画面に出してよい形のレスポンスへ変換する */
export function api<C = unknown>(
  handler: (req: Request, ctx: C) => Promise<Response>,
): (req: Request, ctx?: C) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx as C);
    } catch (err) {
      if (err instanceof ApiError) {
        const extra: Record<string, string> = {};
        if (err.retryAfterSeconds) extra["Retry-After"] = String(err.retryAfterSeconds);
        return json({ error: { code: err.code, message: err.message } }, err.status, [], extra);
      }
      // 秘密が混ざらないよう、エラーの種類だけを記録する
      const e = err as { name?: string; code?: string };
      console.error("api error:", e?.name ?? "Error", e?.code ?? "");
      return json({ error: { code: "internal", message: "うまく処理できませんでした。しばらくしてからお試しください" } }, 500);
    }
  };
}
