// ブラウザ側から API を呼ぶ小さな道具。秘密の値は保存しない（CSRFトークンもメモリ上だけ）。
let csrfToken: string | null = null;
export function setCsrfToken(t: string | null) { csrfToken = t; }

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

export async function callApi<T = Record<string, unknown>>(
  method: Method,
  path: string,
  body?: unknown,
  opts: { idempotencyKey?: string } = {},
): Promise<ApiResult<T>> {
  // オフライン中は、保存などの変更操作を送らない（通信が戻っても自動では送らない）
  if (method !== "GET" && typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, status: 0, message: "オフラインのため保存できません。通信が戻ってから、もう一度お試しください" };
  }
  try {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
    if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/")) window.location.replace("/login");
      if (method !== "GET" && res.status !== 401) void import("@/lib/sfx").then((m) => m.playSfx("error")).catch(() => {});
      return { ok: false, status: res.status, message: data?.error?.message ?? "うまく処理できませんでした" };
    }
    if (typeof data?.csrfToken === "string") csrfToken = data.csrfToken;
    if (method !== "GET") void import("@/lib/sfx").then((m) => { const k = m.sfxForApi(method, path); if (k) m.playSfx(k); if (/^\/api\/(points\/(clear|week-clear)|gacha\/(quests\/claim|login))/.test(path)) void import("@/lib/gacha/mood").then((x) => x.setMood("fun")); }).catch(() => {});
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, message: "通信できませんでした。電波の状態を確認して、もう一度お試しください" };
  }
}

/** ファイルをダウンロードする API（バックアップの書き出し）用。成功したら中身と推奨ファイル名を返す */
export async function downloadApi(
  path: string,
  body: unknown,
): Promise<{ ok: true; blob: Blob; filename: string } | { ok: false; status: number; message: string }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, status: 0, message: "オフラインのため書き出せません。通信が戻ってから、もう一度お試しください" };
  }
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
    const res = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), credentials: "same-origin" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && typeof window !== "undefined") window.location.replace("/login");
      return { ok: false, status: res.status, message: data?.error?.message ?? "うまく処理できませんでした" };
    }
    const filename = res.headers.get("X-Backup-Filename") ?? "risyu-backup.risyubak";
    return { ok: true, blob: await res.blob(), filename };
  } catch {
    return { ok: false, status: 0, message: "通信できませんでした。電波の状態を確認して、もう一度お試しください" };
  }
}
