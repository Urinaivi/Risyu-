"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ErrorText, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATEGORY_LABEL } from "@/lib/gacha/avatar";
import { RARITIES, RARITY_ORDER, type Category, type Rarity } from "@/lib/gacha/engine";

type Part = { id: string; themeId: string; name: string; category: Category; rarity: Rarity; imagePath: string | null; count: number; equipped: number; reserved: number; free: number; price: number };
type SaleRow = { batchId: string; name: string; rarity: string; qty: number; total: number; at: string };
type Preview = { total: number; lines: { name: string; qty: number; unit: number; total: number }[] };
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
  const [qty, setQty] = useState(1);
  const [pre, setPre] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [bulk, setBulk] = useState(false);
  const [keepOne, setKeepOne] = useState(true);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [bulkPre, setBulkPre] = useState<Preview | null>(null);
  const [rid, setRid] = useState(() => crypto.randomUUID());
  const load = useCallback(() => { callApi<Dex>("GET", "/api/gacha/dex").then((r) => { if (r.ok) setD(r.data); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  const close = () => { setSel(null); setPre(null); setMsg(null); setQty(1); };
  async function preview() {
    if (!sel) return;
    setBusy(true); setMsg(null);
    const r = await callApi<Preview>("POST", "/api/gacha/sell", { items: [{ partId: sel.id, qty }], dryRun: true });
    setBusy(false);
    if (r.ok) setPre(r.data); else setMsg(r.message);
  }
  async function sell() {
    if (!sel) return;
    setBusy(true); setMsg(null);
    const r = await callApi<{ total: number }>("POST", "/api/gacha/sell", { items: [{ partId: sel.id, qty }], requestId: rid });
    setBusy(false);
    if (!r.ok) { setMsg(r.message); setPre(null); return; }
    setRid(crypto.randomUUID()); setSales(null); close(); load();
  }
  const qtyOf = (p: Part) => Math.max(0, p.free - (keepOne ? 1 : 0));
  const bulkLines = () => (d?.parts ?? []).filter((p) => marked.has(p.id) && qtyOf(p) > 0).map((p) => ({ partId: p.id, qty: qtyOf(p) }));
  async function bulkPreview() {
    const items = bulkLines();
    if (items.length === 0) { setMsg("売るアイテムを選んでください"); return; }
    setBusy(true); setMsg(null);
    const r = await callApi<Preview>("POST", "/api/gacha/sell", { items, dryRun: true });
    setBusy(false);
    if (r.ok) setBulkPre(r.data); else setMsg(r.message);
  }
  async function bulkSell() {
    const items = bulkLines();
    setBusy(true); setMsg(null);
    const r = await callApi<{ total: number }>("POST", "/api/gacha/sell", { items, requestId: rid });
    setBusy(false);
    if (!r.ok) { setMsg(r.message); setBulkPre(null); return; }
    setRid(crypto.randomUUID()); setSales(null); setBulkPre(null); setMarked(new Set()); setBulk(false); load();
  }
  async function showSales() { const r = await callApi<{ sales: SaleRow[] }>("GET", "/api/gacha/sales"); if (r.ok) setSales(r.data.sales); }
  const list = useMemo(() => {
    if (!d) return [];
    const l = d.parts.filter((p) => (theme === "all" || p.themeId === theme) && (cat === "all" || p.category === cat) && (rar === "all" || p.rarity === rar) && (!q.trim() || p.name.includes(q.trim())));
    return l.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "ja") : sort === "owned" ? Number(b.count > 0) - Number(a.count > 0) : RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity]);
  }, [d, theme, cat, rar, q, sort]);
  if (!d) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  const pct = (id: string) => { const t = d.parts.filter((p) => p.themeId === id); return t.length ? Math.floor((t.filter((p) => p.count > 0).length / t.length) * 100) : 0; };
  return (
    <div className="flex flex-col gap-3">
      <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
      <div className="grid grid-cols-2 gap-2">
        {d.themes.map((t) => (
          <button key={t.id} type="button" onClick={() => setTheme(theme === t.id ? "all" : t.id)}
            className={`rounded-2xl border-2 bg-surface p-2 text-left text-sm ${theme === t.id ? "border-accent" : "border-border"}`}>
            <span className="font-bold">{t.name}{t.ended ? "（終了）" : ""}</span><br />
            <span className="text-xs font-bold text-accent-strong">{pct(t.id)}％ COMPLETE</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">アイテムをタップすると、着せ替え・売却・交換ができます。</p>
      <input className={inputClass} placeholder="名前で検索" aria-label="名前で検索" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid grid-cols-3 gap-2">
        <select className={inputClass} aria-label="カテゴリ" value={cat} onChange={(e) => setCat(e.target.value as Category | "all")}><option value="all">全カテゴリ</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={inputClass} aria-label="レアリティ" value={rar} onChange={(e) => setRar(e.target.value as Rarity | "all")}><option value="all">全レア</option>{RARITIES.map((r) => <option key={r}>{r}</option>)}</select>
        <select className={inputClass} aria-label="並び替え" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="rarity">レア順</option><option value="owned">入手順</option><option value="name">名前順</option></select>
      </div>
      <p className="text-sm">{list.filter((p) => p.count > 0).length} / {list.length} 入手済み</p>
      <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-2">
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant={bulk ? "primary" : "ghost"} onClick={() => { setBulk(!bulk); setMarked(new Set()); setMsg(null); }}>{bulk ? "まとめ売りをやめる" : "まとめて売る"}</Button>
        </div>
        {bulk && (
          <>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={keepOne} onChange={(e) => { setKeepOne(e.target.checked); setMarked(new Set()); }} />1個ずつ残す（ダブった分だけ売る）</label>
            <p className="text-xs text-muted">売りたいアイテムをタップして選びます。装備中・交換中の分は売れません。</p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="ghost" onClick={() => setMarked(new Set(list.filter((p) => qtyOf(p) > 0).map((p) => p.id)))}>表示中を全部選ぶ</Button>
              <Button type="button" variant="ghost" onClick={() => setMarked(new Set())}>選択をはずす</Button>
            </div>
            <ErrorText message={msg} />
            <Button type="button" busy={busy} disabled={marked.size === 0} onClick={bulkPreview}>
              {marked.size}種類・＋{(d.parts.filter((p) => marked.has(p.id)).reduce((a, p) => a + p.price * qtyOf(p), 0)).toLocaleString("ja-JP")}チケット　内容を確認
            </Button>
          </>
        )}
      </div>
      {list.length === 0 && <p className="py-6 text-center text-sm text-muted">条件に合うパーツがありません</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {list.map((p) => (
          <button key={p.id} type="button" onClick={() => {
            if (bulk) { if (qtyOf(p) <= 0) { setMsg(p.count === 0 ? "持っていないアイテムは売れません" : keepOne ? "売れるのは、2個目以降の分だけです（下のチェックを外すと、1個目も売れます）" : "いま売れる分がありません"); return; } setMsg(null); setMarked((m) => { const n = new Set(m); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; }); return; }
            setSel(p); setQty(1); setPre(null); setMsg(null); }}
            aria-label={p.count > 0 ? `${p.name}の操作を選ぶ` : `${p.name}（未入手）を試着する`}
            className={`flex flex-col items-center rounded-2xl border-2 bg-surface p-1 ${bulk && marked.has(p.id) ? "border-accent ring-2 ring-accent" : "border-border"} ${bulk && qtyOf(p) <= 0 ? "opacity-40" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.imagePath && <img src={p.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 56, height: 56, ...(p.count > 0 ? {} : { filter: "brightness(0) opacity(.15)" }) }} />}
            <span className={`text-[10px] font-bold ${p.count > 0 ? RC[p.rarity] : "text-muted"}`}>{p.count > 0 ? p.rarity : "？？？"}</span>
            <span className="w-full truncate text-center text-[10px]">{p.count > 0 ? p.name : "未入手"}</span>
            {p.count > 1 && <span className="text-[10px] text-muted">×{p.count}</span>}
            {bulk && marked.has(p.id) && <span className="text-[10px] font-bold text-accent-strong">売る ×{qtyOf(p)}</span>}
          </button>
        ))}
      </div>
      <div className="mt-2">
        {sales === null ? <button type="button" onClick={showSales} className="text-sm text-accent-strong underline">売却の履歴を見る</button> : (
          sales.length === 0 ? <p className="text-sm text-muted">売却の履歴はまだありません</p> : (
            <ul className="flex flex-col gap-1 text-sm">{sales.slice(0, 30).map((x) => <li key={x.batchId + x.name}>{new Date(x.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}　{x.name} ×{x.qty}　<span className="text-muted">＋{x.total}チケット</span></li>)}</ul>
          )
        )}
      </div>
      <Modal open={bulkPre !== null} onClose={() => { if (!busy) setBulkPre(null); }} title="まとめて売却の確認">
        {bulkPre && (
          <div className="flex flex-col gap-2 text-sm">
            <ul className="max-h-60 overflow-y-auto">{bulkPre.lines.map((l) => <li key={l.name}>「{l.name}」 ×{l.qty}（1個 {l.unit}チケット）</li>)}</ul>
            <p className="text-lg font-bold">🎟️ ＋{bulkPre.total.toLocaleString("ja-JP")} チケット</p>
            <p className="text-xs text-muted">売ったアイテムは、元に戻せません。</p>
            <ErrorText message={msg} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setBulkPre(null)}>やめる</Button>
              <Button busy={busy} onClick={bulkSell}>売却する</Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={sel !== null} onClose={close} title={sel ? (sel.count > 0 ? sel.name : "試着") : ""}>
        {sel && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {sel.imagePath && <img src={sel.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 56, height: 56 }} />}
              <div className="text-sm">
                <p className={`font-bold ${RC[sel.rarity]}`}>{sel.rarity}</p>
                {sel.count > 0 ? (
                  <p>持っている数 <b>{sel.count}</b>{sel.equipped > 0 && "（装備中 1）"}{sel.reserved > 0 && `（交換中 ${sel.reserved}）`}</p>
                ) : <p className="text-muted">まだ持っていません</p>}
              </div>
            </div>
            <ErrorText message={msg} />
            {pre ? (
              <div className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-3 text-sm">
                <p className="font-bold">売却の確認</p>
                {pre.lines.map((l) => <p key={l.name}>「{l.name}」 ×{l.qty}（1個 {l.unit}チケット）</p>)}
                <p className="text-lg font-bold">🎟️ ＋{pre.total.toLocaleString("ja-JP")} チケット</p>
                <p className="text-xs text-muted">売ったアイテムは、元に戻せません。</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" busy={busy} onClick={() => setPre(null)}>やめる</Button>
                  <Button busy={busy} onClick={sell}>売却する</Button>
                </div>
              </div>
            ) : (
              <>
                {sel.count === 0 && <Link href={`/gacha/dress?try=${sel.id}`} className="block"><Button type="button" variant="ghost">試着する</Button></Link>}
                {sel.count > 0 && (
                  <>
                    <div className="rounded-2xl border border-border p-3">
                      <p className="mb-2 text-sm font-bold">売却（1個 {sel.price}チケット）</p>
                      {sel.free > 0 ? (
                        <div className="flex items-center gap-3">
                          <button type="button" aria-label="個数を減らす" className="h-10 w-10 rounded-full border border-border bg-surface text-lg font-bold" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                          <span className="w-10 text-center text-lg font-bold" aria-live="polite">{qty}</span>
                          <button type="button" aria-label="個数を増やす" className="h-10 w-10 rounded-full border border-border bg-surface text-lg font-bold" onClick={() => setQty(Math.min(sel.free, qty + 1))}>＋</button>
                          <span className="text-xs text-muted">売れるのは {sel.free}個まで</span>
                        </div>
                      ) : <p className="text-xs text-muted">いま売れる分がありません（装備中・交換中の分は売れません）</p>}
                      {sel.free > 0 && <div className="mt-2"><Button type="button" busy={busy} onClick={preview}>売却の内容を確認</Button></div>}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
