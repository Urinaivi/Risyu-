import type { DebtStatus } from "@/lib/money-calc";
import { STATUS_LABEL } from "@/lib/money-calc";

export type DebtItem = {
  id: string; title: string; paidBy: string; paidByName: string; debtorId: string; debtorName: string;
  totalPaid: number; amount: number; remaining: number; status: DebtStatus; occurredOn: string; occurredTime: string | null; memo: string;
  source: "manual" | "gas" | "split"; sourceDetail: Record<string, unknown>; version: number; createdAt: string;
  deletedAt: string | null; hasHistory: boolean;
};

export const SOURCE_LABEL = { manual: "手入力", gas: "ガソリン代", split: "割り勘" } as const;

export function StatusChip({ status }: { status: DebtStatus }) {
  const cls = status === "settled" ? "bg-ok/15 text-ok" : status === "partial" ? "bg-accent-soft text-accent-strong" : "bg-primary/10 text-primary";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{STATUS_LABEL[status]}</span>;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${y}/${Number(m)}/${Number(d)}`;
}

export function formatDateTime(iso: string, time: string | null): string {
  return time ? `${formatDate(iso)} ${time}` : formatDate(iso);
}
