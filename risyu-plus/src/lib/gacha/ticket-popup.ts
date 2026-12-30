"use client";
/** チケットをもらったときの、大きなポップアップを出す合図（画面のどこからでも呼べる） */
export const TICKET_EVENT = "risyu:ticket-get";
export type TicketGet = { n: number; label?: string };
export function showTicketGet(n: number, label?: string): void {
  if (typeof window === "undefined" || !Number.isFinite(n) || n <= 0) return;
  window.dispatchEvent(new CustomEvent<TicketGet>(TICKET_EVENT, { detail: { n: Math.floor(n), label } }));
}
