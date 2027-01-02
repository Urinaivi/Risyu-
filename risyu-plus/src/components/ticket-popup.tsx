"use client";
import { useEffect, useRef, useState } from "react";
import { TICKET_EVENT, type TicketGet } from "@/lib/gacha/ticket-popup";
import { playSfx } from "@/lib/sfx";

/** 「（チケットの絵）○○チケットゲット！」を、画面の真ん中に大きく出す。何も押さなくても、少しで消える（押すとすぐ消える） */
export function TicketPopup() {
  const [q, setQ] = useState<(TicketGet & { id: number })[]>([]);
  const idRef = useRef(0);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<TicketGet>).detail;
      const id = ++idRef.current;
      setQ((l) => [...l, { ...d, id }].slice(-3));
      playSfx("ticket");
      setTimeout(() => setQ((l) => l.filter((x) => x.id !== id)), 2400 + (q.length > 0 ? 0 : 0));
    };
    window.addEventListener(TICKET_EVENT, on);
    return () => window.removeEventListener(TICKET_EVENT, on);
  }, [q.length]);
  const cur = q[q.length - 1];
  if (!cur) return null;
  return (
    <div role="status" aria-live="assertive" key={cur.id} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25" onClick={() => setQ([])}>
      <div className="ticket-pop mx-6 flex flex-col items-center gap-1 rounded-[2rem] border-4 border-[#ffd37a] bg-[#fff8e6] px-8 py-6 text-center shadow-[0_10px_30px_rgba(180,90,120,.35)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gacha/ui/ticket.png" alt="" draggable={false} className="h-24 w-auto object-contain drop-shadow" style={{ imageRendering: "pixelated" }} />
        {cur.label && <p className="text-sm font-bold text-[#8a5a3a]">{cur.label}</p>}
        <p className="text-4xl font-extrabold text-[#d6336c]">{cur.n.toLocaleString("ja-JP")}チケット</p>
        <p className="text-3xl font-extrabold text-[#d6336c]">ゲット！</p>
        <span aria-hidden className="text-2xl">✨🎉✨</span>
      </div>
    </div>
  );
}
