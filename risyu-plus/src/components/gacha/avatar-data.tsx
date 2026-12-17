"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/lib/api-client";
import type { ExprKey, Layer } from "@/lib/gacha/avatar";

export type AvatarInfo = { userId: string; nickname: string; avatarName: string | null; streak: number; layers: Layer[]; faces?: Partial<Record<ExprKey, Layer[]>>; isMe: boolean; motion?: number; rescue?: { strokes: number; target: number } | null };
export type AvatarsData = { avatars: AvatarInfo[]; incomingExchanges: number; secrets: { nickname: string; partName: string; at: string }[] };

/** 二人のアバターを読み込む。everyMs を渡すと、見えているあいだだけ、その間隔で読み直す（相手の着替えが反映される） */
export function useAvatars(everyMs?: number) {
  const [data, setData] = useState<AvatarsData | null>(null);
  const load = useCallback(async () => {
    const r = await callApi<AvatarsData>("GET", "/api/gacha/avatars");
    if (r.ok) setData(r.data);
  }, []);
  useEffect(() => {
    if (!everyMs) return;
    const id = setInterval(() => { if (!document.hidden) void load(); }, everyMs);
    return () => clearInterval(id);
  }, [everyMs, load]);
  return { data, load };
}

/** 「おやすみしたぶん」をなでて取り戻す：なでた回数をまとめて送り、100回で連続日数がもどる */
export function useRescue(initial: { strokes: number; target: number } | null | undefined, onRestored: () => void) {
  const [st, setSt] = useState<{ strokes: number; target: number } | null>(initial ?? null);
  const [restored, setRestored] = useState<number | null>(null);
  const synced = useRef(initial);
  useEffect(() => { if (initial !== synced.current) { synced.current = initial; setSt(initial ?? null); } }, [initial]);
  const report = useCallback(async (n: number) => {
    if (!st) return;
    const r = await callApi<{ strokes: number; target: number; restored: boolean; streak?: number }>("POST", "/api/gacha/rescue", { strokes: Math.min(100, Math.max(1, n)) });
    if (!r.ok) return;
    if (r.data.restored) { setSt(null); setRestored(r.data.streak ?? null); onRestored(); }
    else setSt({ strokes: r.data.strokes, target: r.data.target });
  }, [st, onRestored]);
  return { rescue: st, restored, report };
}

export function RescueBanner({ rescue, restored }: { rescue: { strokes: number; target: number } | null; restored: number | null }) {
  if (restored !== null) return <p className="mb-2 rounded-2xl bg-accent-soft px-3 py-2 text-center text-sm font-bold">💖 連続ログインが {restored}日 にもどったよ！</p>;
  if (!rescue) return null;
  return (
    <p className="mb-2 rounded-2xl bg-accent-soft px-3 py-2 text-center text-sm font-bold">
      🥺 しばらくぶり… アバターをなでなでしてあげよう（{rescue.strokes}/{rescue.target}）
    </p>
  );
}
