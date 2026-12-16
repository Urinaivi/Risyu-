/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";

type P = { id: string; name: string; rarity: string; imagePath: string | null };
type Ex = { id: string; mine: boolean; status: string; give: P | null; want: P | null };
type Data = { partner: { nickname: string } | null; incoming: Ex[]; outgoing: Ex[]; recent: Ex[]; myTradable: P[]; partnerTradable: P[] };
const STATUS: Record<string, string> = { completed: "成立", declined: "ことわった", cancelled: "取り消し" };

function Chip({ p, on, onClick }: { p: P; on?: boolean; onClick?: () => void }) {
  const body = (<>{p.imagePath && <img src={p.imagePath} alt="" width={36} height={54} style={{ imageRendering: "pixelated", width: 36, height: 54 }} />}<span className="text-[10px] font-bold">{p.rarity}</span><span className="w-full truncate text-center text-[10px]">{p.name}</span></>);
  const cls = `flex w-20 shrink-0 flex-col items-center rounded-2xl border-2 bg-surface p-1 ${on ? "border-accent ring-2 ring-accent" : "border-border"}`;
  return onClick ? <button type="button" aria-pressed={on} onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

export function ExchangeView() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [give, setGive] = useState<string | null>(null);
  const [want, setWant] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { callApi<Data>("GET", "/api/gacha/exchange").then((r) => { if (r.ok) setD(r.data); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  async function act(id: string, a: "accept" | "decline" | "cancel") {
    setBusy(true); setErr(null);
    const r = await callApi("POST", `/api/gacha/exchange/${id}/${a}`, {});
    setBusy(false); if (!r.ok) setErr(r.message); load();
  }
  async function send() {
    if (!give || !want) return;
    setBusy(true); setErr(null);
    const r = await callApi("POST", "/api/gacha/exchange", { give, want });
    setBusy(false); if (!r.ok) setErr(r.message); else { setGive(null); setWant(null); }
    load();
  }
  if (!d) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  const row = (e: Ex, actions: React.ReactNode) => (
    <li key={e.id} className="flex flex-col gap-2 rounded-2xl border border-border p-2">
      <div className="flex items-center justify-around">
        <div className="text-center text-xs">{e.mine ? "あなたが渡す" : `${d.partner?.nickname ?? "相手"}が渡す`}{e.give && <Chip p={e.give} />}</div>
        <span aria-hidden>⇄</span>
        <div className="text-center text-xs">{e.mine ? `${d.partner?.nickname ?? "相手"}が渡す` : "あなたが渡す"}{e.want && <Chip p={e.want} />}</div>
      </div>
      {actions}
    </li>
  );
  return (
    <div className="flex flex-col gap-3">
      <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
      <ErrorText message={err} />
      {d.incoming.length > 0 && (
        <Card title="お願いが届いています">
          <ul className="flex flex-col gap-2">
            {d.incoming.map((e) => row({ ...e, give: e.want, want: e.give, mine: false }, (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" busy={busy} onClick={() => act(e.id, "decline")}>ことわる</Button>
                <Button busy={busy} onClick={() => act(e.id, "accept")}>交換する</Button>
              </div>
            )))}
          </ul>
        </Card>
      )}
      <Card title="交換をお願いする">
        {!d.partner ? <p className="text-sm text-muted">相手がまだ登録されていません</p> : (
          <>
            <p className="mb-2 text-xs text-muted">ダブっているパーツだけ、1個ずつ交換できます（手元に1個は残ります）。相手が承認したときに成立します。</p>
            <p className="mb-1 text-sm font-bold">あなたが渡すパーツ</p>
            {d.myTradable.length === 0 ? <p className="mb-2 text-xs text-muted">いまは、ダブっているパーツがありません</p> : (
              <div className="mb-3 flex gap-2 overflow-x-auto pb-1">{d.myTradable.map((p) => <Chip key={p.id} p={p} on={give === p.id} onClick={() => setGive(give === p.id ? null : p.id)} />)}</div>
            )}
            <p className="mb-1 text-sm font-bold">{d.partner.nickname}さんからもらうパーツ</p>
            {d.partnerTradable.length === 0 ? <p className="mb-2 text-xs text-muted">いまは、相手に交換に出せるパーツがありません</p> : (
              <div className="mb-3 flex gap-2 overflow-x-auto pb-1">{d.partnerTradable.map((p) => <Chip key={p.id} p={p} on={want === p.id} onClick={() => setWant(want === p.id ? null : p.id)} />)}</div>
            )}
            <Button onClick={send} busy={busy} disabled={!give || !want}>交換をお願いする</Button>
          </>
        )}
      </Card>
      {d.outgoing.length > 0 && (
        <Card title="お願い中">
          <ul className="flex flex-col gap-2">{d.outgoing.map((e) => row(e, <Button variant="ghost" busy={busy} onClick={() => act(e.id, "cancel")}>取り消す</Button>))}</ul>
        </Card>
      )}
      {d.recent.length > 0 && (
        <Card title="これまで">
          <ul className="flex flex-col gap-1 text-sm">{d.recent.map((e) => <li key={e.id}>{e.give?.name} ⇄ {e.want?.name}　<span className="text-muted">{STATUS[e.status]}</span></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
