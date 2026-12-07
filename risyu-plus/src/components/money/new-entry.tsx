"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { GasForm, ManualForm, SplitForm, type FormValue } from "./entry-forms";
import { useMoneyContext, useSubmit } from "./use-money";

const TITLES = { manual: "手入力で記録", gas: "ガソリン代を記録", split: "割り勘を記録" } as const;

export function NewEntry({ kind }: { kind: keyof typeof TITLES }) {
  const router = useRouter();
  const { ctx, error: ctxError } = useMoneyContext();
  const { submit, busy, error } = useSubmit();
  const [defaults, setDefaults] = useState<{ distanceTenths: number; efficiencyTenths: number; priceTenths: number } | null | undefined>(kind === "gas" ? undefined : null);

  useEffect(() => {
    if (kind !== "gas") return;
    let alive = true;
    callApi<{ settings: { distanceTenths: number; efficiencyTenths: number; priceTenths: number } | null }>("GET", "/api/gas-settings").then((r) => {
      if (alive) setDefaults(r.ok ? r.data.settings : null);
    });
    return () => { alive = false; };
  }, [kind]);

  async function onSubmit(v: FormValue) {
    const r = await submit<{ id: string }>("POST", "/api/debts", v);
    if (r.ok) router.replace(`/money/${r.data.id}`);
  }

  let body: React.ReactNode;
  if (ctxError) body = <p role="alert" className="text-sm text-danger">{ctxError}</p>;
  else if (!ctx || defaults === undefined) body = <p className="text-sm text-muted">読み込み中…</p>;
  else if (!ctx.partner) body = <p className="text-sm">相手がまだ登録されていないため、記録できません。マイページから招待コードを発行してください。</p>;
  else {
    const common = { me: ctx.me, partner: ctx.partner, busy, error, onSubmit, submitLabel: "登録する" };
    body = kind === "manual" ? <ManualForm {...common} /> : kind === "gas" ? <GasForm {...common} defaults={defaults} /> : <SplitForm {...common} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/money" className="text-sm text-accent-strong underline">← お金の一覧へ</Link>
      <Card title={TITLES[kind]}>{body}</Card>
    </div>
  );
}
