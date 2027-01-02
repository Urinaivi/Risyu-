"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { CATALOG, CATEGORIES, CATEGORY_LABEL, MAX_RANK, RANK_NAMES, unlockedAt, type Catalog, type Category, type Item } from "@/lib/gacha/barista";
import type { BaristaState } from "@/lib/gacha/barista-types";
import { Badge, ItemIcon, Panel, SceneBox, Screen } from "./barista-ui";

/** 図鑑：カテゴリ別／ランク別。まだ解放していないものは、ロックされて見える */
export function BaristaDex() {
  const [rank, setRank] = useState<number | null>(null);
  const [catalog, setCatalog] = useState<Catalog>(CATALOG);
  const [mode, setMode] = useState<"cat" | "rank">("cat");
  const [cat, setCat] = useState<Category>("bean");
  const [r, setR] = useState(1);
  const [sel, setSel] = useState<{ item: Item; label: string } | null>(null);
  useEffect(() => { void callApi<BaristaState>("GET", "/api/gacha/barista").then((x) => { if (x.ok) { setRank(x.data.rank); setR(x.data.rank); setCatalog(x.data.catalog); } }); }, []);
  const entries: { item: Item; label: string }[] = mode === "cat" ? catalog[cat].map((item) => ({ item, label: CATEGORY_LABEL[cat] })) : unlockedAt(r, catalog).map(({ cat: c, item }) => ({ item, label: CATEGORY_LABEL[c] }));
  const tab = (on: boolean) => `min-h-10 rounded-full border-2 px-4 text-sm font-extrabold ${on ? "border-[#e9799f] bg-[#ffe3ec]" : "border-[#e8c9bb] bg-white/80"}`;
  const side = (on: boolean) => `min-h-10 w-full shrink-0 rounded-2xl border-2 px-2 text-left text-sm font-extrabold ${on ? "border-[#e9799f] bg-[#ffe3ec]" : "border-[#ecd5c9] bg-white/80"}`;
  return (
    <Screen>
      <SceneBox kind="cafe" dim={0.25} />
      <div className="absolute left-3 top-3 flex items-center gap-2">
        <Link href="/gacha/minigame/barista" aria-label="もどる" className="flex h-11 min-w-11 items-center justify-center rounded-2xl border-2 border-[#e8c9bb] bg-[#fff4ee]/95 px-3 text-lg font-extrabold shadow-[0_3px_0_#d9b4a4]">←</Link>
        <Badge>📖 図鑑</Badge>
        {rank !== null && <Badge>ランク {rank}</Badge>}
      </div>
      <div className="absolute right-3 top-3 flex gap-2"><button type="button" className={tab(mode === "cat")} onClick={() => { setMode("cat"); setSel(null); }}>カテゴリ</button><button type="button" className={tab(mode === "rank")} onClick={() => { setMode("rank"); setSel(null); }}>ランク</button></div>
      {rank === null ? <p className="absolute inset-0 flex items-center justify-center font-extrabold text-white">読み込み中…</p> : (
        <div className="absolute bottom-3 left-3 right-3 top-16 flex gap-2">
          <Panel className="flex w-[26vw] min-w-[7.5rem] flex-col gap-1.5 overflow-y-auto p-2">
            {mode === "cat"
              ? CATEGORIES.map((c) => <button key={c} type="button" className={side(cat === c)} onClick={() => { setCat(c); setSel(null); }}>{CATEGORY_LABEL[c]}</button>)
              : Array.from({ length: MAX_RANK }, (_, i) => i + 1).map((n) => <button key={n} type="button" className={side(r === n)} onClick={() => { setR(n); setSel(null); }}>ランク{n}{n <= rank ? "" : " 🔒"}</button>)}
          </Panel>
          <Panel className="flex min-w-0 flex-1 flex-col p-2">
            {mode === "rank" && <p className="mb-1 text-center text-sm font-extrabold">ランク {r}：{RANK_NAMES[r - 1]}</p>}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {entries.length === 0 ? <p className="p-3 text-center text-sm">このランクで新しく解放されるものは、ありません</p> : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {entries.map(({ item, label }) => {
                    const open = item.rank <= rank, on = sel?.item.id === item.id && sel.label === label;
                    return (
                      <button key={label + item.id} type="button" onClick={() => setSel({ item, label })} className={`flex min-h-[4.6rem] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1 text-center ${on ? "border-[#e9799f] bg-[#ffe3ec]" : "border-[#ecd5c9] bg-white/80"} ${open ? "" : "opacity-55"}`}>
                        <span className="text-2xl" aria-hidden>{open ? <ItemIcon emoji={item.emoji} /> : "🔒"}</span>
                        <span className="text-[11px] font-extrabold leading-tight">{open ? item.name : "？？？"}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <p className="mt-1 shrink-0 rounded-xl bg-white/70 px-2 py-1.5 text-xs font-bold">
              {sel ? (sel.item.rank <= rank ? <><ItemIcon emoji={sel.item.emoji} /> {sel.item.name}（{sel.label}）：{sel.item.note}</> : `🔒 ランク${sel.item.rank}（${RANK_NAMES[sel.item.rank - 1]}）で解放されます`) : "気になるものをタッチすると、くわしく見られます"}
            </p>
          </Panel>
        </div>
      )}
    </Screen>
  );
}
