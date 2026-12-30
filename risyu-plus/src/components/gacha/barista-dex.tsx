"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATALOG, CATEGORIES, CATEGORY_LABEL, MAX_RANK, RANK_NAMES, unlockedAt } from "@/lib/gacha/barista";
import type { BaristaState } from "@/lib/gacha/barista-types";

/** 図鑑：カテゴリ別／ランク別。まだ解放していないものは、ロックされて見える */
export function BaristaDex() {
  const [rank, setRank] = useState<number | null>(null);
  const [mode, setMode] = useState<"cat" | "rank">("cat");
  useEffect(() => { void callApi<BaristaState>("GET", "/api/gacha/barista").then((r) => { if (r.ok) setRank(r.data.rank); }); }, []);
  if (rank === null) return <p className="text-sm text-muted">読み込み中…</p>;
  const cell = (emoji: string, name: string, note: string, r: number) => {
    const open = r <= rank;
    return (<li key={name + r} className={`flex items-center gap-3 rounded-2xl border border-border px-3 py-2 ${open ? "bg-surface" : "bg-accent-soft/40 opacity-60"}`}>
      <span className="text-2xl" aria-hidden>{open ? emoji : "🔒"}</span>
      <span className="flex-1"><span className="block text-sm font-bold">{open ? name : "？？？"}</span><span className="block text-xs text-muted">{open ? note : `ランク${r}で解放`}</span></span>
    </li>);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        {(["cat", "rank"] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} className={`min-h-12 flex-1 rounded-full border-2 text-sm font-bold ${mode === m ? "border-primary bg-accent-soft" : "border-border"}`}>{m === "cat" ? "カテゴリ別" : "ランク別"}</button>)}
      </div>
      {mode === "cat"
        ? CATEGORIES.map((c) => <Card key={c} title={CATEGORY_LABEL[c]}><ul className="flex flex-col gap-2">{CATALOG[c].map((x) => cell(x.emoji, x.name, x.note, x.rank))}</ul></Card>)
        : Array.from({ length: MAX_RANK }, (_, i) => i + 1).map((r) => {
          const u = unlockedAt(r);
          return <Card key={r} title={`ランク ${r}：${RANK_NAMES[r - 1]}${r <= rank ? "" : "（ロック中）"}`}>{u.length === 0 ? <p className="text-sm text-muted">このランクで新しく解放されるものは、ありません</p> : <ul className="flex flex-col gap-2">{u.map(({ cat, item }) => cell(item.emoji, `${item.name}（${CATEGORY_LABEL[cat]}）`, item.note, r))}</ul>}</Card>;
        })}
      <Link href="/gacha/minigame/barista" className="flex min-h-12 items-center justify-center rounded-full border border-border text-sm font-bold">← バリスタEverydayへ</Link>
    </div>
  );
}
