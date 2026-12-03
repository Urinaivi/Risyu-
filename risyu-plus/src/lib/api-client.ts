// ブラウザ側から API を呼ぶ小さな道具。秘密の値は保存しない（CSRFトークンもメモリ上だけ）。
let csrfToken: string | null = null;
export function setCsrfToken(t: string | null) { csrfToken = t; }

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export async function callApi<T = Record<string, unknown>>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, status: res.status, message: data?.error?.message ?? "うまく処理できませんでした" };
    if (typeof data?.csrfToken === "string") csrfToken = data.csrfToken;
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, message: "通信できませんでした。電波の状態を確認して、もう一度お試しください" };
  }
}
