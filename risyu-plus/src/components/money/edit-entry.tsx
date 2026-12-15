"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Card, ErrorText, Field, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { tenthsToText } from "@/lib/money-calc";
import type { DebtItem } from "./debt-views";
import { GasForm, ManualForm, SplitForm, type EntryBody, type FormValue, type Side } from "./entry-forms";
import { useMoneyContext, useSubmit } from "./use-money";

type Detail = { debt: DebtItem; me: { id: string; nickname: string } };

/** 保存済みの記録を、いまログインしている人の視点の入力値に戻す */
function toInitial(d: DebtItem, meId: string): EntryBody {
  const side = (id: string): Side => (id === meId ? "me" : "partner");
  const x = d.sourceDetail as Record<string, unknown>;
  if (d.source === "gas") {
    return {
      occurredOn: d.occurredOn, occurredTime: d.occurredTime, accountantSide: side(d.paidBy), bearer: x.bearer,
      distance: tenthsToText(Number(x.distanceTenths)), efficiency: tenthsToText(Number(x.efficiencyTenths)), price: tenthsToText(Number(x.priceTenths)),
    };
  }
  if (d.source === "split") {
    const amounts = x.amounts as Record<string, number>;
    const partnerId = Object.keys(amounts).find((k) => k !== meId) ?? "";
    return { occurredOn: d.occurredOn, occurredTime: d.occurredTime, myAmount: amounts[meId] ?? 0, partnerAmount: amounts[partnerId] ?? 0, bearerSide: side(String(x.bearerId)) };
  }
  return { occurredOn: d.occurredOn, occurredTime: d.occurredTime, debtorSide: side(d.debtorId), totalPaid: d.totalPaid, amount: d.amount };
}

export function EditEntry({ id }: { id: string }) {
  const router = useRouter();
  const { ctx } = useMoneyContext();
  const [data, setData] = useState<Detail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const { submit, busy, error } = useSubmit();

  useEffect(() => {
    let alive = true;
    callApi<Detail>("GET", `/api/debts/${id}`).then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else if (r.status === 404) setNotFound(true);
    });
    return () => { alive = false; };
  }, [id]);

  if (notFound) return <p className="py-8 text-center text-sm">記録が見つかりません。</p>;
  if (!data || !ctx) return <p className="py-8 text-center text-sm text-muted">読み込み中…</p>;
  const d = data.debt;
  if (d.deletedAt) return <p className="py-8 text-center text-sm">削除済みの記録は編集できません。</p>;

  async function save(v: { title: string; memo: string; entry?: EntryBody }) {
    const r = await submit("PATCH", `/api/debts/${id}`, { expectedVersion: d.version, ...v });
    if (r.ok) router.replace(`/money/${id}`);
  }

  let body: React.ReactNode;
  if (d.hasHistory) {
    body = <TitleMemoForm key={d.id} initialTitle={d.title} initialMemo={d.memo} busy={busy} error={error} onSubmit={(t, m) => save({ title: t, memo: m })} />;
  } else if (!ctx.partner) {
    body = <p className="text-sm">相手が登録されていないため編集できません。</p>;
  } else {
    const common = {
      me: ctx.me, partner: ctx.partner, busy, error, submitLabel: "保存する",
      initial: { title: d.title, memo: d.memo, entry: toInitial(d, ctx.me.id) },
      onSubmit: (v: FormValue) => save(v),
    };
    body = d.source === "manual" ? <ManualForm {...common} /> : d.source === "gas" ? <GasForm {...common} /> : <SplitForm {...common} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/money/${id}`} className="text-sm text-accent-strong underline">← 記録へ戻る</Link>
      <Card title="記録を編集">
        {d.hasHistory && <p className="mb-4 text-sm text-muted">返済や相殺の履歴があるため、項目名とメモだけ編集できます。金額などを変えるには、先に返済と相殺をすべて取り消してください。</p>}
        {body}
      </Card>
    </div>
  );
}

function TitleMemoForm({ initialTitle, initialMemo, busy, error, onSubmit }: {
  initialTitle: string; initialMemo: string; busy: boolean; error: string | null; onSubmit: (title: string, memo: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [memo, setMemo] = useState(initialMemo);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(title, memo); }}>
      <ErrorText message={error} />
      <Field label="項目名"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={50} required className={inputClass} /></Field>
      <Field label="メモ"><textarea value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} rows={2} className={inputClass} /></Field>
      <Button type="submit" busy={busy}>保存する</Button>
    </form>
  );
}
