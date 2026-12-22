"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ErrorText, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATEGORY_LABEL } from "@/lib/gacha/avatar";
import { RARITIES, RARITY_ORDER, type Category, type Rarity } from "@/lib/gacha/engine";

type Part = { id: string; themeId: string; name: string; category: Category; rarity: Rarity; imagePath: string | null; count: number; equipped: number; reserved: number; free: number; price: number };
type Dex = { themes: { id: string; name: string; kind: string; ended: boolean }[]; parts: Part[] };
const RC: Record<Rarity, string> = { N: "text-muted", R: "text-sky-600", SR: "text-fuchsia-600", SSR: "text-amber-600", SECRET: "text-violet-600" };

export function DexView() {
  const [d, setD] = useState<Dex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [theme, setTheme] = useState("all");
  const [cat, setCat] = useState<Category | "all">("all");
  const [rar, setRar] = useState<Rarity | "all">("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"rarity" | "name" | "owned">("rarity");
  const [sel, setSel] = useState<Part | null>(null);
  const load = useCallback(() => { callApi<Dex>("GET", "/api/gacha/dex").then((r) => { if (r.ok) setD(r.data); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => {
    if (!d) return [];
    const l = d.parts.filter((p) => (theme === "all" || p.themeId === theme) && (cat === "all" || p.category === cat) && (rar === "all" || p.rarity === rar) && (!q.trim() || p.name.includes(q.trim())));
    return l.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "ja") : sort === "owned" ? Number(b.count > 0) - Number(a.count > 0) : RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity]);
  }, [d, theme, cat, rar, q, sort]);
  if (!d) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  const pct = (id: string) => { const t = d.parts.filter((p) => p.themeId === id); return t.length ? Math.floor((t.filter((p) => p.count > 0).length / t.length) * 100) : 0; };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
        <Link href="/gacha/sell" className="text-sm text-accent-strong underline">アイテム売却へ ＞</Link>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {d.themes.map((t) => (
          <button key={t.id} type="button" onClick={() => setTheme(theme === t.id ? "all" : t.id)}
            className={`rounded-2xl border-2 bg-surface p-2 text-left text-sm ${theme === t.id ? "border-accent" : "border-border"}`}>
            <span className="font-bold">{t.name}{t.ended ? "（終了）" : ""}</span><br />
            <span className="text-xs font-bold text-accent-strong">{pct(t.id)}％ COMPLETE</span>
          </button>
        ))}
      </div>
      <input className={inputClass} placeholder="名前で検索" aria-label="名前で検索" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid grid-cols-3 gap-2">
        <select className={inputClass} aria-label="カテゴリ" value={cat} onChange={(e) => setCat(e.target.value as Category | "all")}><option value="all">全カテゴリ</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={inputClass} aria-label="レアリティ" value={rar} onChange={(e) => setRar(e.target.value as Rarity | "all")}><option value="all">全レア</option>{RARITIES.map((r) => <option key={r}>{r}</option>)}</select>
        <select className={inputClass} aria-label="並び替え" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="rarity">レア順</option><option value="owned">入手順</option><option value="name">名前順</option></select>
      </div>
      <p className="text-sm">{list.filter((p) => p.count > 0).length} / {list.length} 入手済み</p>
      {list.length === 0 && <p className="py-6 text-center text-sm text-muted">該当するアイテムがありません</p>}
      <div className="grid grid-cols-4 gap-2">
        {list.map((p) => (
          <button key={p.id} type="button" onClick={() => setSel(p)} aria-label={p.count > 0 ? `${p.name}を見る` : `${p.name}（未入手）を見る`}
            className="flex flex-col items-center rounded-2xl border-2 border-border bg-surface p-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.imagePath && <img src={p.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 56, height: 56, ...(p.count > 0 ? {} : { filter: "brightness(0) opacity(.15)" }) }} />}
            <span className={`text-[10px] font-bold ${p.count > 0 ? RC[p.rarity] : "text-muted"}`}>{p.count > 0 ? p.rarity : "？？？"}</span>
            <span className="w-full truncate text-center text-[10px]">{p.count > 0 ? p.name : "未入手"}</span>
            {p.count > 1 && <span className="text-[10px] text-muted">×{p.count}</span>}
          </button>
        ))}
      </div>
      <Modal open={sel !== null} onClose={() => setSel(null)} title={sel ? (sel.count > 0 ? sel.name : "未入手のアイテム") : ""}>
        {sel && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {sel.imagePath && <img src={sel.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 64, height: 64 }} />}
              <div className="text-sm">
                <p className={`font-bold ${RC[sel.rarity]}`}>{sel.rarity}・{CATEGORY_LABEL[sel.category]}</p>
                {sel.count > 0 ? <p>持っている数 <b>{sel.count}</b>{sel.equipped > 0 && "（装備中 1）"}{sel.reserved > 0 && `（交換中 ${sel.reserved}）`}</p> : <p className="text-muted">まだ持っていません</p>}
              </div>
            </div>
            {sel.count === 0 && <Link href={`/gacha/dress?try=${sel.id}`} className="block"><Button type="button" variant="ghost">試着する</Button></Link>}
            {sel.count > 1 && <Link href="/gacha/sell" className="block"><Button type="button" variant="ghost">アイテム売却へ</Button></Link>}
          </div>
        )}
      </Modal>
    </div>
  );
}
