"use client";
import { useEffect, useRef, useState } from "react";
import { callApi, newIdempotencyKey, type ApiResult, type Method } from "@/lib/api-client";

export type Person = { id: string; nickname: string };
export type MoneyContext = { me: Person; partner: Person | null };

/** 自分と相手の情報を取得する */
export function useMoneyContext(): { ctx: MoneyContext | null; error: string | null } {
  const [ctx, setCtx] = useState<MoneyContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<MoneyContext>("GET", "/api/money-context").then((r) => {
      if (!alive) return;
      if (r.ok) setCtx(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);
  return { ctx, error };
}

/**
 * 送信用。通信が途中で切れて結果が分からないときは、同じ識別キーで再送できるようにし、
 * 二重登録を防ぐ。サーバーから返事があったら、キーを作り直す。
 */
export function useSubmit() {
  const keyRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit<T = Record<string, unknown>>(method: Method, path: string, body?: unknown): Promise<ApiResult<T>> {
    if (busy) return { ok: false, status: 0, message: "処理中です" };
    setBusy(true); setError(null);
    keyRef.current ??= newIdempotencyKey();
    const r = await callApi<T>(method, path, body, { idempotencyKey: keyRef.current });
    if (r.ok || r.status !== 0) keyRef.current = null;
    setBusy(false);
    if (!r.ok) setError(r.message);
    return r;
  }
  return { submit, busy, error, setError };
}

export function nowTimeJst(): string {
  return new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
}
export function todayJst(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}
