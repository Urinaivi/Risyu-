"use client";
import { Who } from "@/components/people";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { formatYen, tenthsToText } from "@/lib/money-calc";
import { formatDate, formatDateTime, SOURCE_LABEL, StatusChip, type DebtItem } from "./debt-views";
import { todayJst, useSubmit } from "./use-money";

export type PaymentItem = {
  id: string; amount: number; paidOn: string; memo: string; createdByName: string; createdAt: string;
  voidedAt: string | null; voidedByName: string | null;
};
type OffsetRef = { offsetId: string; executedAt: string; allocated: number; valid: number };
type Detail = { debt: DebtItem; payments: PaymentItem[]; offsets: OffsetRef[]; me: { id: string; nickname: string } };

export function DebtDetail({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    const r = await callApi<Detail>("GET", `/api/debts/${id}`);
    if (r.ok) { setData(r.data); setLoadError(null); }
    else if (r.status === 404) setNotFound(true);
    else setLoadError(r.message);
  }, [id]);

  useEffect(() => {
    let alive = true;
    callApi<Detail>("GET", `/api/debts/${id}`).then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else if (r.status === 404) setNotFound(true); else setLoadError(r.message);
    });
    return () => { alive = false; };
  }, [id]);

  const pay = useSubmit();
  const act = useSubmit();
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayJst());
  const [memo, setMemo] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  if (notFound) return <p className="py-8 text-center text-sm">記録が見つかりません。<Link href="/money" className="text-accent-strong underline">一覧へ戻る</Link></p>;
  if (!data) return <p className="py-8 text-center text-sm text-muted">{loadError ?? "読み込み中…"}</p>;
  const { debt: d, payments } = data;
  const deleted = d.deletedAt !== null;

  async function addPayment(ev: React.FormEvent) {
    ev.preventDefault();
    const t = amount.trim().normalize("NFKC").replace(/,/g, "");
    if (!/^\d{1,10}$/.test(t) || Number(t) < 1) return setLocalError("返済額を1円以上の整数で入力してください");
    if (Number(t) > d.remaining) return setLocalError(`返済額は残額（${formatYen(d.remaining)}）以下にしてください`);
    setLocalError(null);
    const r = await pay.submit("POST", `/api/debts/${id}/payments`, { amount: Number(t), paidOn, memo });
    if (r.ok) { setAmount(""); setMemo(""); await load(); }
  }
  async function payFull() {
    const r = await pay.submit("POST", `/api/debts/${id}/payments`, { full: true, paidOn, memo });
    if (r.ok) { setAmount(""); setMemo(""); await load(); }
  }
  async function voidPayment(pid: string) {
    const r = await act.submit("POST", `/api/payments/${pid}/void`);
    await load();
    return r;
  }
  async function remove() {
    const r = await act.submit("DELETE", `/api/debts/${id}`);
    if (r.ok) router.replace("/money"); else await load();
  }

  const detail = d.sourceDetail as Record<string, number | string>;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/money" className="text-sm text-accent-strong underline">← お金の一覧へ</Link>

      <Card>
        <div className="mb-2 flex items-start justify-between gap-2">
          <h1 className="text-lg font-semibold">{d.title}</h1>
          {deleted ? <span className="rounded-full bg-border px-2 py-0.5 text-xs">削除済み</span> : <StatusChip status={d.status} />}
        </div>
        <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
          <dt className="text-muted">日時</dt><dd>{formatDateTime(d.occurredOn, d.occurredTime)}</dd>
          <dt className="text-muted">種類</dt><dd>{SOURCE_LABEL[d.source]}</dd>
          <dt className="text-muted">受け取る人（会計者）</dt><dd><Who name={d.paidByName} size="xs" /></dd>
          <dt className="text-muted">返す人</dt><dd>{d.debtorName}</dd>
          <dt className="text-muted">支払総額</dt><dd>{formatYen(d.totalPaid)}</dd>
          <dt className="text-muted">返す額</dt><dd>{formatYen(d.amount)}</dd>
          <dt className="text-muted">残額</dt><dd className="font-semibold">{formatYen(d.remaining)}</dd>
          {d.source === "gas" && <>
            <dt className="text-muted">計算</dt>
            <dd>{tenthsToText(Number(detail.distanceTenths))}km ÷ {tenthsToText(Number(detail.efficiencyTenths))}km/L × {tenthsToText(Number(detail.priceTenths))}円/L（{(Number(detail.usageHundredths) / 100).toFixed(2)}L）</dd>
          </>}
          {d.source === "split" && <>
            <dt className="text-muted">会計額</dt>
            <dd>{Object.entries(detail.amounts as unknown as Record<string, number>).map(([uid, a]) => `${uid === data.me.id ? data.me.nickname : uid === d.paidBy ? d.paidByName : d.debtorName} ${formatYen(a)}`).join(" / ")}</dd>
          </>}
          {d.memo && <><dt className="text-muted">メモ</dt><dd className="whitespace-pre-wrap">{d.memo}</dd></>}
        </dl>
        {!deleted && (
          <div className="mt-4"><Link href={`/money/${id}/edit`} className="flex min-h-12 items-center justify-center rounded-xl border border-border bg-surface px-4 text-base font-semibold">編集する</Link></div>
        )}
      </Card>

      {!deleted && d.remaining > 0 && (
        <Card title="返済を登録">
          <form onSubmit={addPayment}>
            <ErrorText message={localError ?? pay.error} />
            <Field label="返済額（円）" hint={`残額 ${formatYen(d.remaining)} まで`}><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} /></Field>
            <Field label="返済日"><input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required className={`${inputClass} min-w-0 max-w-full appearance-none`} /></Field>
            <Field label="メモ（任意）"><input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} className={inputClass} /></Field>
            <div className="flex flex-col gap-2">
              <Button type="submit" busy={pay.busy}>返済を登録</Button>
              <ConfirmButton variant="primary" label={`返済済みにする（残額 ${formatYen(d.remaining)}）`} message={`残額 ${formatYen(d.remaining)} の全額を返済済みにします。よろしいですか？`} confirmLabel="返済済みにする" onConfirm={payFull} busy={pay.busy} />
            </div>
          </form>
        </Card>
      )}

      <Card title="返済の履歴">
        {act.error && <ErrorText message={act.error} />}
        {payments.length === 0 ? <p className="text-sm text-muted">返済はまだありません。</p> : (
          <ul className="flex flex-col gap-3">
            {payments.map((p) => (
              <li key={p.id} className={`rounded-xl border border-border p-3 text-sm ${p.voidedAt ? "bg-bg text-muted" : "bg-field"}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className={p.voidedAt ? "line-through" : "font-semibold"}>{formatYen(p.amount)}</span>
                  <span className="text-xs">{formatDate(p.paidOn)}</span>
                </div>
                <p className="text-xs text-muted">登録：<Who name={p.createdByName} size="xs" />{p.memo ? ` ・ ${p.memo}` : ""}</p>
                {p.voidedAt ? <p className="mt-1 text-xs">取り消し済み（{p.voidedByName}）</p> : !deleted && (
                  <div className="mt-2"><ConfirmButton label="この返済を取り消す" message={`${formatYen(p.amount)} の返済を取り消し、残額を元に戻します。よろしいですか？`} confirmLabel="取り消す" onConfirm={() => voidPayment(p.id)} busy={act.busy} /></div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data.offsets.length > 0 && (
        <Card title="相殺の履歴">
          <ul className="flex flex-col gap-2">
            {data.offsets.map((o) => (
              <li key={o.offsetId + o.executedAt}>
                <Link href={`/money/offsets/${o.offsetId}`} className="block rounded-xl border border-border bg-field p-3 text-sm">
                  相殺 {formatYen(o.allocated)}{o.valid !== o.allocated && <span className="text-muted">（有効 {formatYen(o.valid)}）</span>}
                  <span className="ml-2 text-xs text-muted">{new Date(o.executedAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!deleted && (
        <Card title="この記録を削除">
          {d.hasHistory ? <p className="text-sm text-muted">有効な返済や相殺があるため、削除できません。すべて取り消すと削除できます。</p> : (
            <>
              <p className="mb-3 text-sm text-muted">削除すると一覧から非表示になります（データは「削除済み」に残ります）。</p>
              <ConfirmButton label="削除する" message="この記録を削除します。よろしいですか？" confirmLabel="削除する" onConfirm={remove} busy={act.busy} />
            </>
          )}
        </Card>
      )}
    </div>
  );
}
