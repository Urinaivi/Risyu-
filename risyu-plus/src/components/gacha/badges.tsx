"use client";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { callApi } from "@/lib/api-client";

export type Badges = { exchange: number; draw: number; dress: number; dex: number; album: number; minigame: number; total: number };
export type SeenKey = "draw" | "dress" | "dex" | "album";
const KEYS: SeenKey[] = ["draw", "dress", "dex", "album"];
/** 画面のパス → 「見た」ことにする種類 */
const PAGE_KEY: [string, SeenKey][] = [["/gacha/draw", "draw"], ["/gacha/dress", "dress"], ["/gacha/dex", "dex"], ["/gacha/album", "album"]];
const EVT = "risyu-badges-refresh";

// 「見た日時」は、この端末のCookieに残す（大事なデータではないので）
const ck = (k: string) => `risyu_seen_${k}`;
function readSeen(k: SeenKey): string | null {
  try { return document.cookie.match(new RegExp(`(?:^|; )${ck(k)}=([^;]*)`))?.[1] ?? null; } catch { return null; }
}
function writeSeen(k: SeenKey, iso: string) {
  try { document.cookie = `${ck(k)}=${iso}; path=/; max-age=31536000; samesite=lax`; } catch { /* Cookieが使えない端末では、赤丸が出ないだけ */ }
}
const nowIso = () => new Date().toISOString();

/** 赤丸の数を、ときどき取りにいく。いま見ている画面の種類は、「見た」ことにして赤丸を消す */
export function useBadges(): Badges | null {
  const path = usePathname();
  const [b, setB] = useState<Badges | null>(null);
  const load = useCallback(async () => {
    const seen: string[] = [];
    for (const k of KEYS) {
      let v = readSeen(k);
      if (!v) { v = nowIso(); writeSeen(k, v); }    // はじめては、赤丸なしから始める
      seen.push(`${k}:${v}`);
    }
    const r = await callApi<Badges>("GET", `/api/gacha/badges?seen=${encodeURIComponent(seen.join(","))}`);
    if (r.ok) setB(r.data);
  }, []);
  useEffect(() => {
    const hit = PAGE_KEY.find(([p]) => path === p || path.startsWith(p + "/"));
    if (hit) writeSeen(hit[1], nowIso());
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [path, load]);
  useEffect(() => {
    const on = () => { if (!document.hidden) void load(); };
    const iv = setInterval(on, 60000);
    window.addEventListener(EVT, on); document.addEventListener("visibilitychange", on);
    return () => { clearInterval(iv); window.removeEventListener(EVT, on); document.removeEventListener("visibilitychange", on); };
  }, [load]);
  return b;
}
/** 交換の申請を処理したあとなど、すぐ赤丸を数えなおしたいとき */
export const refreshBadges = () => window.dispatchEvent(new Event(EVT));

/** 赤い丸。親に relative をつけて使う。n が 0 なら何も出ない */
export function RedDot({ n = 1, className = "" }: { n?: number; className?: string }) {
  if (n <= 0) return null;
  return <span aria-label={`新着${n}件`} role="status" className={`pointer-events-none absolute flex h-[1.15rem] min-w-[1.15rem] items-center justify-center rounded-full border-2 border-white bg-[#e03131] px-1 text-[0.6rem] font-extrabold leading-none text-white shadow ${className}`}>{n > 9 ? "9+" : n}</span>;
}
