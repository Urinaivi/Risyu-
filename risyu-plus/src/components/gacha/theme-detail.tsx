/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATEGORY_LABEL, DRESS_TABS, layerList, toggleItem, type Equipment, type PartLite } from "@/lib/gacha/avatar";
import type { Category } from "@/lib/gacha/engine";
import { AvatarStack } from "./avatar-stack";
import { RARITY_STYLE, remaining, useGachaHome, type Rarity } from "./gacha-shared";

type DexPart = PartLite & { name: string; rarity: Rarity; themeId: string; count: number };

/** ガチャ詳細画面：テーマの中身を見て、自分のアバターに試着できる。ここから「ガチャ中」の画面へ進む */
export function ThemeDetail({ themeId }: { themeId: string }) {
  const { data: home, error: homeErr } = useGachaHome();
  const [parts, setParts] = useState<DexPart[] | null>(null);
  const [base, setBase] = useState<Equipment | null>(null);
  const [eq, setEq] = useState<Equipment | null>(null);
  const [owned, setOwned] = useState<Map<string, PartLite>>(new Map());
  const [cat, setCat] = useState<Category | "all">("all");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [dex, dress] = await Promise.all([
        callApi<{ parts: DexPart[] }>("GET", "/api/gacha/dex"),
        callApi<{ equipment: Equipment; owned: PartLite[] }>("GET", "/api/gacha/dress"),
      ]);
      if (!alive) return;
      if (!dex.ok) { setErr(dex.message); return; }
      if (!dress.ok) { setErr(dress.message); return; }
      setParts(dex.data.parts);
      setBase(dress.data.equipment); setEq(dress.data.equipment);
      setOwned(new Map(dress.data.owned.map((p) => [p.id, p])));
    })();
    return () => { alive = false; };
  }, []);

  const theme = home?.themes.find((t) => t.id === themeId);
  const list = useMemo(() => {
    const rank: Record<string, number> = { SECRET: 5, SSR: 4, SR: 3, R: 2, N: 1 };
    return (parts ?? []).filter((p) => p.themeId === themeId).sort((a, b) => rank[b.rarity] - rank[a.rarity]);   // レア度の高い順
  }, [parts, themeId]);
  const byId = useMemo(() => {
    const m = new Map<string, PartLite>(owned);
    for (const p of parts ?? []) m.set(p.id, p);
    return m;
  }, [owned, parts]);
  if (!home || !parts || !eq || !base) return err || homeErr ? <ErrorText message={err ?? homeErr} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  if (!theme) return <div className="flex flex-col gap-3"><Link href="/gacha/draw" className="text-sm text-accent-strong underline">← ガチャ一覧へ</Link><p className="py-6 text-center text-sm text-muted">このガチャは見つかりません</p></div>;

  const get = (id: string) => byId.get(id);
  const layers = layerList(eq, get);
  const worn = new Set(eq.items);
  const cats = DRESS_TABS.filter((c) => list.some((p) => p.category === c));
  const shown = list.filter((p) => cat === "all" || p.category === cat);
  const changed = JSON.stringify(eq.items) !== JSON.stringify(base.items);
  const pick = (p: DexPart) => { const r = toggleItem(eq, p, get); setMsg(r.error ?? null); if (!r.error) setEq(r.eq); };
  const pct = theme.total ? Math.floor((theme.owned / theme.total) * 100) : 0;
  const draw = (n: 1 | 10) => `/gacha/draw/${theme.id}/play?count=${n}`;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/gacha/draw" className="text-sm text-accent-strong underline">← ガチャ一覧へ</Link>
      <Card>
        {theme.imagePath && <img src={theme.imagePath} alt="" className="mb-2 aspect-[1672/941] w-full rounded-2xl object-contain" />}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-primary">{theme.name}</h2>
            {theme.description && <p className="text-xs text-muted">{theme.description}</p>}
          </div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${theme.ended ? "bg-border text-muted" : "bg-accent-soft text-accent-strong"}`}>{theme.ended ? "終了" : remaining(theme.endsAt)}</span>
        </div>
        <p className="mt-2 text-sm font-bold">{pct}％ COMPLETE <span className="text-xs font-normal text-muted">（{theme.owned}/{theme.total}）</span></p>
        {!theme.ended ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href={draw(1)} aria-disabled={home.tickets < home.prices.single} className={`flex min-h-12 items-center justify-center rounded-full border border-border bg-surface text-sm font-bold ${home.tickets < home.prices.single ? "pointer-events-none opacity-50" : ""}`}>1回 {home.prices.single}</Link>
            <Link href={draw(10)} aria-disabled={home.tickets < home.prices.ten} className={`flex min-h-12 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-text ${home.tickets < home.prices.ten ? "pointer-events-none opacity-50" : ""}`}>10連 {home.prices.ten}</Link>
          </div>
        ) : <p className="mt-2 text-xs text-muted">このガチャは終了しました</p>}
        <p className="mt-2 text-xs text-muted">いまのチケット：{home.tickets.toLocaleString("ja-JP")}</p>
      </Card>

      <Card title="試着">
        <p className="mb-2 text-xs text-muted">アイテムをタップすると、自分のアバターに着せてみられます（持っていないものも試せます）。ここでは保存されません。</p>
        <div className="mx-auto w-full max-w-[240px] overflow-hidden rounded-2xl border border-border" style={{ aspectRatio: "143 / 146", background: "linear-gradient(var(--surface), var(--accent-soft))" }}>
          <AvatarStack layers={layers} scale={240 / 143} label="試着中のアバター" fluid />
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button variant="ghost" onClick={() => { setEq(base); setMsg(null); }} disabled={!changed}>もとの姿に戻す</Button>
          <Link href="/gacha/dress" className="flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-bold">お着換えへ</Link>
        </div>
        {msg && <p role="alert" className="mt-2 text-center text-xs text-danger">{msg}</p>}
      </Card>

      <div role="tablist" className="flex gap-1 overflow-x-auto pb-1">
        {(["all", ...cats] as const).map((c) => (
          <button key={c} role="tab" aria-selected={cat === c} type="button" onClick={() => setCat(c)}
            className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${cat === c ? "bg-accent text-white" : "bg-accent-soft"}`}>{c === "all" ? "ぜんぶ" : CATEGORY_LABEL[c]}</button>
        ))}
      </div>
      {shown.length === 0 && <p className="py-4 text-center text-sm text-muted">このガチャには、まだアイテムがありません</p>}
      <ul className="grid grid-cols-3 gap-2">
        {shown.map((p) => (
          <li key={p.id}>
            <button type="button" aria-pressed={worn.has(p.id)} onClick={() => pick(p)}
              className={`flex h-full w-full flex-col items-center gap-1 rounded-2xl border-2 p-1.5 text-center text-[11px] ${worn.has(p.id) ? "border-accent bg-accent-soft" : `${RARITY_STYLE[p.rarity].box}`}`}>
              <span className={`text-[10px] font-bold ${RARITY_STYLE[p.rarity].text}`}>{p.rarity}</span>
              <span className="flex h-14 w-14 items-center justify-center">{p.imagePath && <img src={p.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 56, height: 56 }} />}</span>
              <span className="w-full truncate">{p.name}</span>
              <span className="text-[10px] text-muted">{p.count > 0 ? `所持 ${p.count}` : "未入手"}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
