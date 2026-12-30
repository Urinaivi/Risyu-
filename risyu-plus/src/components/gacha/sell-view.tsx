/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorText, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import { RARITY_ORDER, type Rarity } from "@/lib/gacha/engine";

type Part = { id: string; name: string; rarity: Rarity; imagePath: string | null; count: number; free: number; price: number };
type Preview = { total: number; lines: { name: string; qty: number; unit: number; total: number }[] };
type SaleRow = { batchId: string; name: string; qty: number; total: number; at: string };
const RC: Record<Rarity, string> = { N: "text-muted", R: "text-sky-600", SR: "text-fuchsia-600", SSR: "text-amber-600", SECRET: "text-violet-600" };

/** アイテム売却画面：ダブっているアイテム（2個以上持っているもの）だけを並べる。1個は必ず手元に残す */
export function SellView() {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [tickets, setTickets] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [pre, setPre] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [rid, setRid] = useState(() => crypto.randomUUID());
  const load = useCallback(() => {
    callApi<{ parts: Part[] }>("GET", "/api/gacha/dex").then((r) => { if (r.ok) setParts(r.data.parts); else setErr(r.message); });
    callApi<{ tickets: number }>("GET", "/api/gacha/home").then((r) => { if (r.ok) setTickets(r.data.tickets); });
  }, []);
  useEffect(() => { load(); }, [load]);
  // 売れる数＝ダブり分（持っている数−1）。装備中・交換中の分は売れない
  const max = (p: Part) => Math.max(0, Math.min(p.free, p.count - 1));
  const list = useMemo(() => (parts ?? []).filter((p) => max(p) > 0).sort((a, b) => RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity] || a.name.localeCompare(b.name, "ja")), [parts]);
  const lines = list.filter((p) => (qty[p.id] ?? 0) > 0).map((p) => ({ partId: p.id, qty: Math.min(qty[p.id], max(p)) }));
  const sum = list.reduce((a, p) => a + Math.min(qty[p.id] ?? 0, max(p)) * p.price, 0);
  const set = (p: Part, n: number) => setQty((m) => ({ ...m, [p.id]: Math.max(0, Math.min(max(p), n)) }));

  async function preview() {
    setBusy(true); setErr(null); setDone(null);
    const r = await callApi<Preview>("POST", "/api/gacha/sell", { items: lines, dryRun: true });
    setBusy(false);
    if (r.ok) setPre(r.data); else setErr(r.message);
  }
  async function sell() {
    setBusy(true); setErr(null);
    const r = await callApi<{ total: number }>("POST", "/api/gacha/sell", { items: lines, requestId: rid });
    setBusy(false); setPre(null);
    if (!r.ok) { setErr(r.message); return; }
    setRid(crypto.randomUUID()); setQty({}); setSales(null); setDone(`${r.data.total.toLocaleString("ja-JP")}チケットになりました`); showTicketGet(r.data.total, "売却したよ"); load();
  }
  async function showSales() { const r = await callApi<{ sales: SaleRow[] }>("GET", "/api/gacha/sales"); if (r.ok) setSales(r.data.sales); }

  if (!parts) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
        {tickets !== null && <p className="text-sm">チケット <b>{tickets.toLocaleString("ja-JP")}</b></p>}
      </div>
      <h1 className="text-xl font-bold text-primary">アイテム売却</h1>
      <p className="text-xs text-muted">ダブっているアイテムだけが並びます。1個ずつは手元に残ります。装備中・交換中の分は売れません。売ったアイテムは元に戻せません。</p>
      <ErrorText message={err} />
      {done && <p role="status" className="rounded-2xl bg-accent-soft p-2 text-center text-sm font-bold">🎟️ 売却しました（＋{done}）</p>}
      {list.length === 0 ? <Card><p className="py-4 text-center text-sm text-muted">いま売れるアイテム（ダブり）はありません</p></Card> : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="ghost" onClick={() => setQty(Object.fromEntries(list.map((p) => [p.id, max(p)])))}>ダブりを全部選ぶ</Button>
            <Button type="button" variant="ghost" onClick={() => setQty({})}>選択をはずす</Button>
          </div>
          <ul className="flex flex-col gap-2">
            {list.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2">
                {p.imagePath && <img src={p.imagePath} alt="" style={{ imageRendering: "pixelated", objectFit: "contain", width: 48, height: 48 }} />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold"><span className={RC[p.rarity]}>{p.rarity}</span> {p.name}</p>
                  <p className="text-xs text-muted">持っている {p.count}個・売れる {max(p)}個・1個 {p.price}チケット</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`${p.name}を減らす`} className="size-9 rounded-full border border-border bg-surface text-lg font-bold" onClick={() => set(p, (qty[p.id] ?? 0) - 1)}>−</button>
                  <span className="w-6 text-center font-bold" aria-live="polite">{qty[p.id] ?? 0}</span>
                  <button type="button" aria-label={`${p.name}を増やす`} className="size-9 rounded-full border border-border bg-surface text-lg font-bold" onClick={() => set(p, (qty[p.id] ?? 0) + 1)}>＋</button>
                </div>
              </li>
            ))}
          </ul>
          <div className="sticky bottom-24 z-10 rounded-2xl border-2 border-accent bg-surface p-2 shadow-md">
            <Button type="button" busy={busy} disabled={lines.length === 0} onClick={preview}>{lines.length === 0 ? "売るアイテムを選んでください" : `${lines.length}種類・＋${sum.toLocaleString("ja-JP")}チケット　内容を確認`}</Button>
          </div>
        </>
      )}
      <div>
        {sales === null ? <button type="button" onClick={showSales} className="text-sm text-accent-strong underline">売却の履歴を見る</button> : (
          sales.length === 0 ? <p className="text-sm text-muted">売却の履歴はまだありません</p> : (
            <ul className="flex flex-col gap-1 text-sm">{sales.slice(0, 30).map((x) => <li key={x.batchId + x.name}>{new Date(x.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}　{x.name} ×{x.qty}　<span className="text-muted">＋{x.total}チケット</span></li>)}</ul>
          )
        )}
      </div>
      <Modal open={pre !== null} onClose={() => { if (!busy) setPre(null); }} title="売却の確認">
        {pre && (
          <div className="flex flex-col gap-2 text-sm">
            <ul className="max-h-60 overflow-y-auto">{pre.lines.map((l) => <li key={l.name}>「{l.name}」 ×{l.qty}（1個 {l.unit}チケット）</li>)}</ul>
            <p className="text-lg font-bold">🎟️ ＋{pre.total.toLocaleString("ja-JP")} チケット</p>
            <p className="text-xs text-muted">売ったアイテムは、元に戻せません。</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setPre(null)}>やめる</Button>
              <Button busy={busy} onClick={sell}>売却する</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
