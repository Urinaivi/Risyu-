/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ErrorText, Modal } from "@/components/ui";
import { callApi } from "@/lib/api-client";

type P = { id: string; name: string; rarity: string; imagePath: string | null };
type L = { part: P; qty: number };
type Ex = { id: string; mine: boolean; status: string; give: L[]; want: L[]; resolvedAt: string | null };
type Data = { partner: { nickname: string } | null; incoming: Ex[]; outgoing: Ex[]; recent: Ex[]; myTradable: L[]; partnerTradable: L[] };
const STATUS: Record<string, string> = { completed: "成立", declined: "ことわった", cancelled: "取り消し" };

function Chip({ p, qty, on, onClick }: { p: P; qty?: number; on?: boolean; onClick?: () => void }) {
  const body = (<>{p.imagePath && <img src={p.imagePath} alt="" width={36} height={54} style={{ imageRendering: "pixelated", width: 36, height: 54 }} />}<span className="text-[10px] font-bold">{p.rarity}</span><span className="w-full truncate text-center text-[10px]">{p.name}</span>{qty !== undefined && <span className="text-[10px] text-muted">×{qty}</span>}</>);
  const cls = `flex w-20 shrink-0 flex-col items-center rounded-2xl border-2 bg-surface p-1 ${on ? "border-accent ring-2 ring-accent" : "border-border"}`;
  return onClick ? <button type="button" aria-pressed={on} onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}
const Lines = ({ ls }: { ls: L[] }) => <div className="flex flex-wrap justify-center gap-1">{ls.map((l) => <Chip key={l.part.id} p={l.part} qty={l.qty} />)}</div>;
const names = (ls: L[]) => ls.map((l) => `${l.part.name}×${l.qty}`).join("、");

/** 個数をえらぶ一覧：タップで選ぶ／もう一度タップで外す。選んだら、－＋で個数を変える */
function Picker({ items, sel, setSel }: { items: L[]; sel: Record<string, number>; setSel: (s: Record<string, number>) => void }) {
  return (
    <div className="mb-3 flex flex-col gap-2">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((l) => <Chip key={l.part.id} p={l.part} qty={l.qty} on={l.part.id in sel} onClick={() => { const n = { ...sel }; if (l.part.id in n) delete n[l.part.id]; else n[l.part.id] = 1; setSel(n); }} />)}
      </div>
      {items.filter((l) => l.part.id in sel).map((l) => (
        <div key={l.part.id} className="flex items-center gap-2 text-sm">
          <span className="flex-1 truncate">{l.part.name}</span>
          <button type="button" aria-label={`${l.part.name}を減らす`} className="h-9 w-9 rounded-full border border-border bg-surface font-bold" onClick={() => setSel({ ...sel, [l.part.id]: Math.max(1, sel[l.part.id] - 1) })}>−</button>
          <span className="w-8 text-center font-bold">{sel[l.part.id]}</span>
          <button type="button" aria-label={`${l.part.name}を増やす`} className="h-9 w-9 rounded-full border border-border bg-surface font-bold" onClick={() => setSel({ ...sel, [l.part.id]: Math.min(l.qty, sel[l.part.id] + 1) })}>＋</button>
          <span className="w-14 text-xs text-muted">最大 {l.qty}</span>
        </div>
      ))}
    </div>
  );
}

export function ExchangeView() {
  const first = useSearchParams().get("give");
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [give, setGive] = useState<Record<string, number>>(() => (first ? { [first]: 1 } : {}));
  const [want, setWant] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { callApi<Data>("GET", "/api/gacha/exchange").then((r) => { if (r.ok) setD(r.data); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  async function act(id: string, a: "accept" | "decline" | "cancel") {
    setBusy(true); setErr(null);
    const r = await callApi("POST", `/api/gacha/exchange/${id}/${a}`, {});
    setBusy(false); if (!r.ok) setErr(r.message); load();
  }
  async function send() {
    setBusy(true); setErr(null);
    const body = { give: Object.entries(give).map(([partId, qty]) => ({ partId, qty })), want: Object.entries(want).map(([partId, qty]) => ({ partId, qty })) };
    const r = await callApi("POST", "/api/gacha/exchange", body);
    setBusy(false); setConfirm(false);
    if (!r.ok) setErr(r.message); else { setGive({}); setWant({}); }
    load();
  }
  if (!d) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  const pn = d.partner?.nickname ?? "相手";
  // 選択のうち、いま出せる数を超えたものは外す（他の操作で数が変わったとき）
  const giveL = d.myTradable.filter((l) => l.part.id in give).map((l) => ({ part: l.part, qty: Math.min(give[l.part.id], l.qty) }));
  const wantL = d.partnerTradable.filter((l) => l.part.id in want).map((l) => ({ part: l.part, qty: Math.min(want[l.part.id], l.qty) }));
  const row = (e: Ex, left: L[], right: L[], actions: React.ReactNode) => (
    <li key={e.id} className="flex flex-col gap-2 rounded-2xl border border-border p-2">
      <div className="flex items-center justify-around gap-1">
        <div className="text-center text-xs">あなたが渡す<Lines ls={left} /></div>
        <span aria-hidden>⇄</span>
        <div className="text-center text-xs">{pn}が渡す<Lines ls={right} /></div>
      </div>
      {actions}
    </li>
  );
  return (
    <div className="flex flex-col gap-3">
      <Link href="/gacha/dex" className="text-sm text-accent-strong underline">← コレクションへ</Link>
      <ErrorText message={err} />
      {d.incoming.length > 0 && (
        <Card title="お願いが届いています">
          <ul className="flex flex-col gap-2">
            {d.incoming.map((e) => row(e, e.want, e.give, (
              <>
                <p className="text-xs text-muted">内容を確かめて、よければ「交換する」。成立したあとは取り消せません。</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" busy={busy} onClick={() => act(e.id, "decline")}>ことわる</Button>
                  <Button busy={busy} onClick={() => act(e.id, "accept")}>交換する</Button>
                </div>
              </>
            )))}
          </ul>
        </Card>
      )}
      <Card title="交換をお願いする">
        {!d.partner ? <p className="text-sm text-muted">相手がまだ登録されていません</p> : (
          <>
            <p className="mb-2 text-xs text-muted">{pn}さんと、アイテム同士を交換します（チケットとの交換・片方だけ渡すことはできません）。レアリティや個数が違ってもOK。{pn}さんが承認したときだけ成立します。装備中・交換中のアイテムは出せません。</p>
            <p className="mb-1 text-sm font-bold">あなたが渡すアイテム</p>
            {d.myTradable.length === 0 ? <p className="mb-2 text-xs text-muted">いま、交換に出せるアイテムがありません</p> : <Picker items={d.myTradable} sel={give} setSel={setGive} />}
            <p className="mb-1 text-sm font-bold">{pn}さんに渡してほしいアイテム</p>
            {d.partnerTradable.length === 0 ? <p className="mb-2 text-xs text-muted">いま、相手に交換に出せるアイテムがありません</p> : <Picker items={d.partnerTradable} sel={want} setSel={setWant} />}
            <Button onClick={() => setConfirm(true)} disabled={giveL.length === 0 || wantL.length === 0}>内容を確認する</Button>
          </>
        )}
      </Card>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="交換内容の確認">
        <div className="flex flex-col gap-3 text-sm">
          <p>あなたが渡す：<b>{names(giveL)}</b></p>
          <p>{pn}さんが渡す：<b>{names(wantL)}</b></p>
          <p className="text-xs text-muted">この内容で申請します。{pn}さんが承認すると成立し、成立後は取り消せません。それまでは、これらのアイテムは売却・装備・別の交換に使えません。</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" busy={busy} onClick={() => setConfirm(false)}>もどる</Button>
            <Button busy={busy} onClick={send}>この内容で申請する</Button>
          </div>
        </div>
      </Modal>
      {d.outgoing.length > 0 && (
        <Card title="お願い中（相手の承認待ち）">
          <ul className="flex flex-col gap-2">{d.outgoing.map((e) => row(e, e.give, e.want, <Button variant="ghost" busy={busy} onClick={() => act(e.id, "cancel")}>取り消す</Button>))}</ul>
        </Card>
      )}
      {d.recent.length > 0 && (
        <Card title="交換の履歴">
          <ul className="flex flex-col gap-1 text-sm">{d.recent.map((e) => <li key={e.id}>{e.mine ? names(e.give) : names(e.want)} ⇄ {e.mine ? names(e.want) : names(e.give)}　<span className="text-muted">{STATUS[e.status]}</span></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
