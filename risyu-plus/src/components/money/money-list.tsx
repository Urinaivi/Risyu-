"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Who } from "@/components/people";
import { Card } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { formatYen } from "@/lib/money-calc";
import { formatDateTime, SOURCE_LABEL, StatusChip, type DebtItem } from "./debt-views";

type Summary = { owedToMe: number; iOwe: number; net: number; partnerExists: boolean; partnerName: string | null };
type ListResponse = { debts: DebtItem[]; truncated: boolean; summary: Summary; me: { id: string; nickname: string } };
const VIEWS = [["open", "未精算"], ["settled", "精算済み"], ["deleted", "削除済み"]] as const;

export function MoneyList() {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("open");
  const [who, setWho] = useState<"me" | "partner">("me");
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    callApi<ListResponse>("GET", `/api/debts?view=${view}`).then((r) => {
      if (!alive) return;
      if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
    });
    return () => { alive = false; };
  }, [view]);

  const s = data?.summary;
  const shown = data ? data.debts.filter((d) => (who === "me") === (d.debtorId === data.me.id)) : [];
  const partner = s?.partnerName ?? "相手";

  return (
    <div className="flex flex-col gap-4">
      <Card title="差引">
        {!s ? <p className="text-sm text-muted">{error ?? "読み込み中…"}</p> : (
          <>
            <p className="mb-2 text-lg font-semibold" aria-live="polite">
              {s.net === 0 ? "貸し借りはありません" : s.net > 0 ? `${partner}があなたに ${formatYen(s.net)} 返す` : `あなたが${partner}に ${formatYen(-s.net)} 返す`}
            </p>
            <dl className="grid grid-cols-2 gap-2 text-sm text-muted">
              <div><dt><Who name={s.partnerName} size="xs" />{s.partnerName ? "" : "相手"}の未支払い</dt><dd className="text-text">{formatYen(s.owedToMe)}</dd></div>
              <div><dt>あなたの未支払い</dt><dd className="text-text">{formatYen(s.iOwe)}</dd></div>
            </dl>
          </>
        )}
      </Card>

      {s?.partnerExists !== false && (
        <div className="grid grid-cols-2 gap-2 text-center text-sm">
          <Link href="/money/new" className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-2 py-3 font-semibold text-primary-text">手入力</Link>
          <Link href="/money/gas" className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-2 py-3 font-semibold text-primary-text">ガソリン代</Link>
        </div>
      )}
      {s && s.owedToMe > 0 && s.iOwe > 0 && (
        <Link href="/money/offset" className="flex min-h-12 items-center justify-center rounded-xl border border-accent-strong bg-accent-soft px-4 text-center text-base font-semibold">
          互いの未精算を相殺する
        </Link>
      )}
      {s?.partnerExists === false && <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">相手がまだ登録されていないため、記録を追加できません。</p>}

      {data && (
        <div role="tablist" aria-label="返す人" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1 text-sm">
          {([["me", data.me.nickname], ["partner", partner]] as const).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={who === v} onClick={() => setWho(v)}
              className={`min-h-11 rounded-lg px-2 ${who === v ? "bg-accent-soft font-semibold" : ""}`}>{label}</button>
          ))}
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <span className="shrink-0 text-muted">表示</span>
        <select value={view} onChange={(e) => setView(e.target.value as typeof view)} className="min-h-11 w-full rounded-2xl border border-border bg-field px-3 text-base">
          {VIEWS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </label>

      {error && data && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!data ? null : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">{view === "open" ? "未精算の記録はありません" : view === "settled" ? "精算済みの記録はありません" : "削除した記録はありません"}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((d) => (
            <li key={d.id}>
              <Link href={`/money/${d.id}`} className="block rounded-2xl border border-border bg-surface p-4 shadow-sm">
                <div className="mb-1 flex items-start justify-between gap-2">
                  <span className="font-semibold">{d.title}</span>
                  {d.deletedAt ? <span className="rounded-full bg-border px-2 py-0.5 text-xs">削除済み</span> : <StatusChip status={d.status} />}
                </div>
                <p className="text-sm text-muted">{formatDateTime(d.occurredOn, d.occurredTime)} ・ {SOURCE_LABEL[d.source]} ・ 受け取る人 <Who name={d.paidByName} size="xs" /></p>
                <p className="mt-1 text-sm">
                  {d.debtorName} が返す：<strong>{formatYen(d.remaining)}</strong>
                  {d.remaining !== d.amount && <span className="text-muted">（元 {formatYen(d.amount)}）</span>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-center text-sm"><Link href="/money/offsets" className="text-accent-strong underline">相殺の履歴</Link></p>
      {data?.truncated && <p className="text-center text-xs text-muted">新しい500件までを表示しています。</p>}
    </div>
  );
}
