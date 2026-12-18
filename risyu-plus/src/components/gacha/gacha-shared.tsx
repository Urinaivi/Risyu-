/* eslint-disable @next/next/no-img-element */
"use client";
import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";

export type Theme = { id: string; name: string; description: string | null; kind: "event" | "permanent"; imagePath: string | null; endsAt: string | null; open: boolean; ended: boolean; owned: number; total: number };
export type Quest = { reward: number; id: string; label: string; done: boolean; claimed: boolean };
export type HomeData = { isAdmin: boolean; events: { id: string; name: string; tickets: number }[]; tickets: number; pity: number; pityLimit: number; prices: { single: number; ten: number }; streak: number; themes: Theme[]; quests: Quest[]; allClaimed: boolean; allBonusGranted: boolean };
export type Rarity = "N" | "R" | "SR" | "SSR" | "SECRET";
export type Pull = { partId: string; name: string; rarity: Rarity; imagePath: string | null; isNew: boolean; guarantee: string };
export type Result = { count: 1 | 10; cost: number; pulls: Pull[]; balance: number };
export type Hist = { at: string; themeName: string; partName: string; rarity: Rarity; guarantee: string; imagePath: string | null };

export const RARITY_STYLE: Record<Rarity, { label: string; box: string; text: string }> = {
  N: { label: "N", box: "bg-surface border-border", text: "text-muted" },
  R: { label: "R", box: "bg-sky-50 border-sky-300 dark:bg-sky-950", text: "text-sky-600" },
  SR: { label: "SR", box: "bg-fuchsia-50 border-fuchsia-300 gacha-glow dark:bg-fuchsia-950", text: "text-fuchsia-600" },
  SSR: { label: "SSR", box: "bg-amber-50 border-amber-400 gacha-glow gacha-rainbow dark:bg-amber-950", text: "text-amber-600" },
  SECRET: { label: "SECRET", box: "bg-violet-100 border-violet-500 gacha-glow gacha-rainbow dark:bg-violet-950", text: "text-violet-600" },
};

export function remaining(endsAt: string | null): string {
  if (!endsAt) return "開催中（常設）";
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return "終了しました";
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `あと${d}日${h}時間` : h > 0 ? `あと${h}時間${m}分` : `あと${m}分`;
}
export const jstDateTime = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function PartImg({ src, size = 64 }: { src: string | null; size?: number }) {
  // 仮の絵は小さいので、にじませずにくっきり拡大する
  return src ? <img src={src} alt="" width={size} height={size} style={{ imageRendering: "pixelated", objectFit: "contain", width: size, height: size }} /> : <span style={{ width: size, height: size }} />;
}


/** ガチャのホームの情報（チケット・料金・テーマの一覧）を読み込む */
export function useGachaHome(auto = true) {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    return callApi<HomeData>("GET", "/api/gacha/home").then((r) => { if (r.ok) setData(r.data); else setError(r.message); });
  }, []);
  useEffect(() => { if (auto) void load(); }, [auto, load]);
  return { data, error, load, setError };
}
