"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Card, ConfirmButton, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { formatYen } from "@/lib/money-calc";
import { formatDate } from "./debt-views";
import { useSubmit } from "./use-money";

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const STATUS = { active: "有効", partial: "一部取り消し済み", reversed: "取り消し済み" } as const;

// ---------- 相殺の確認と実行 ----------
type Preview = {
  version: number; possible: boolean; reason?: string; amount?: number;
  lines?: { debtId: string; title: string; occurredOn: string; debtorName: string; paidByName: string; remaining: number; allocate: number; after: number }[];
  netBefore?: { debtorName: string; amount: number } | null;
  netAfter?: { debtorName: string; amount: number } | null;
};

function NetText({ net }: { net: { debtorName: string; amount: number } | null | undefined }) {
  return <>{net ? `${net.debtorName}が ${formatYen(net.amount)} 返す` : "貸し借りなし"}</>;
}

export function OffsetConfirm() {
  const router = useRouter();
  const [p, setP] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { submit, busy, error: submitError } = useSubmit();

  useEffect(() => {
    let alive = true;
    callApi<Preview>("GET", "/api/offsets/preview").then((r) => {
      if (!alive) return;
      if (r.ok) setP(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);

  async function run() {
    if (!p) return;
    const r = await submit<{ id: string }>("POST", "/api/offsets", { expectedVersion: p.version });
    if (r.ok) router.replace(`/money/offsets/${r.data.id}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/money" className="text-sm text-accent-strong underline">← お金の一覧へ</Link>
      <Card title="相殺の確認">
        {error && <ErrorText message={error} />}
        {!p && !error && <p className="text-sm text-muted">読み込み中…</p>}
        {p && !p.possible && <p className="text-sm">{p.reason}</p>}
        {p?.possible && (
          <>
            <p className="mb-3 text-sm">互いの未精算を打ち消します。<strong>相殺額：{formatYen(p.amount!)}</strong>（古い記録から順に割り当てます）</p>
            <ul className="mb-4 flex flex-col gap-2">
              {p.lines!.map((l) => (
                <li key={l.debtId} className="rounded-xl border border-border bg-field p-3 text-sm">
                  <p className="font-semibold">{l.title}</p>
                  <p className="text-xs text-muted">{formatDate(l.occurredOn)} ・ 会計者 {l.paidByName} ・ 返す人 {l.debtorName}</p>
                  <p>残額 {formatYen(l.remaining)} → <strong>{formatYen(l.after)}</strong>（相殺 {formatYen(l.allocate)}）</p>
                </li>
              ))}
            </ul>
            <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm">
              <p>相殺前：<NetText net={p.netBefore} /></p>
              <p>相殺後：<strong><NetText net={p.netAfter} /></strong></p>
            </div>
            <ErrorText message={submitError} />
            <ConfirmButton variant="primary" label="相殺を実行する" message={`${formatYen(p.amount!)} を相殺します。あとから取り消すこともできます。よろしいですか？`} confirmLabel="実行する" onConfirm={run} busy={busy} />
          </>
        )}
      </Card>
    </div>
  );
}

// ---------- 相殺の履歴 ----------
type ListItem = { id: string; amount: number; validAmount: number; status: keyof typeof STATUS; executedAt: string; executedByName: string };

export function OffsetList() {
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<{ offsets: ListItem[] }>("GET", "/api/offsets").then((r) => {
      if (!alive) return;
      if (r.ok) setItems(r.data.offsets); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);
  return (
    <div className="flex flex-col gap-4">
      <Link href="/money" className="text-sm text-accent-strong underline">← お金の一覧へ</Link>
      <Card title="相殺の履歴">
        {error && <ErrorText message={error} />}
        {!items && !error && <p className="text-sm text-muted">読み込み中…</p>}
        {items?.length === 0 && <p className="text-sm text-muted">相殺の履歴はまだありません。</p>}
        <ul className="flex flex-col gap-2">
          {items?.map((o) => (
            <li key={o.id}>
              <Link href={`/money/offsets/${o.id}`} className="block rounded-xl border border-border bg-field p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <strong>{formatYen(o.amount)}</strong>
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs">{STATUS[o.status]}</span>
                </div>
                <p className="text-xs text-muted">{fmtDateTime(o.executedAt)} ・ 実行：{o.executedByName}{o.status === "partial" && ` ・ 有効 ${formatYen(o.validAmount)}`}</p>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ---------- 相殺の詳細と取り消し ----------
type Detail = {
  id: string; amount: number; validAmount: number; status: keyof typeof STATUS; executedAt: string; executedByName: string;
  allocations: { allocationId: string; debtId: string; title: string; occurredOn: string; debtorName: string; paidByName: string; allocated: number; reversed: number; valid: number; remainingNow: number }[];
  reversals: { id: string; amount: number; executedAt: string; executedByName: string; lines: { debtId: string; title: string; amount: number }[] }[];
};
type RevPreview = {
  version: number; amount: number;
  lines: { debtId: string; title: string; debtorName: string; amount: number; remainingBefore: number; remainingAfter: number }[];
};

export function OffsetDetail({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState<{ target: string | null; preview: RevPreview } | null>(null);
  const { submit, busy, error: submitError, setError: setSubmitError } = useSubmit();

  const load = useCallback(async () => {
    const r = await callApi<Detail>("GET", `/api/offsets/${id}`);
    if (r.ok) setD(r.data); else if (r.status === 404) setNotFound(true); else setError(r.message);
  }, [id]);

  useEffect(() => {
    let alive = true;
    callApi<Detail>("GET", `/api/offsets/${id}`).then((r) => {
      if (!alive) return;
      if (r.ok) setD(r.data); else if (r.status === 404) setNotFound(true); else setError(r.message);
    });
    return () => { alive = false; };
  }, [id]);

  async function startReversal(target: string | null) {
    setSubmitError(null); setRev(null);
    const r = await callApi<RevPreview>("GET", `/api/offsets/${id}/reversals/preview${target ? `?debtId=${target}` : ""}`);
    if (r.ok) setRev({ target, preview: r.data }); else { setSubmitError(r.message); await load(); }
  }
  async function confirmReversal() {
    if (!rev) return;
    const r = await submit("POST", `/api/offsets/${id}/reversals`, { expectedVersion: rev.preview.version, debtId: rev.target });
    if (r.ok || r.status === 409) { setRev(null); await load(); }
  }

  if (notFound) return <p className="py-8 text-center text-sm">相殺が見つかりません。<Link href="/money/offsets" className="text-accent-strong underline">履歴へ</Link></p>;
  if (!d) return <p className="py-8 text-center text-sm text-muted">{error ?? "読み込み中…"}</p>;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/money/offsets" className="text-sm text-accent-strong underline">← 相殺の履歴へ</Link>
      <Card>
        <div className="mb-1 flex items-start justify-between gap-2">
          <h1 className="text-lg font-semibold">相殺 {formatYen(d.amount)}</h1>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs">{STATUS[d.status]}</span>
        </div>
        <p className="text-sm text-muted">{fmtDateTime(d.executedAt)} ・ 実行：{d.executedByName}</p>
        {d.status !== "active" && <p className="mt-1 text-sm">現在有効な相殺額：{formatYen(d.validAmount)}</p>}
      </Card>

      <Card title="対象の記録">
        <ErrorText message={submitError} />
        <ul className="flex flex-col gap-2">
          {d.allocations.map((a) => (
            <li key={a.allocationId} className="rounded-xl border border-border bg-field p-3 text-sm">
              <Link href={`/money/${a.debtId}`} className="font-semibold underline">{a.title}</Link>
              <p className="text-xs text-muted">{formatDate(a.occurredOn)} ・ 会計者 {a.paidByName} ・ 返す人 {a.debtorName}</p>
              <p>相殺 {formatYen(a.allocated)}{a.reversed > 0 && <>（取り消し {formatYen(a.reversed)} ／ 有効 {formatYen(a.valid)}）</>}</p>
              <p className="text-xs text-muted">現在の残額 {formatYen(a.remainingNow)}</p>
              {a.valid > 0 && (
                <div className="mt-2">
                  <button type="button" onClick={() => startReversal(a.debtId)} disabled={busy}
                    className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm font-semibold">この記録の相殺を取り消す</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {d.validAmount > 0 && (
          <div className="mt-3">
            <button type="button" onClick={() => startReversal(null)} disabled={busy}
              className="min-h-12 w-full rounded-xl border border-border bg-surface px-4 text-base font-semibold">この相殺をすべて取り消す</button>
          </div>
        )}
      </Card>

      {rev && (
        <Card title="取り消しの確認">
          <p className="mb-3 text-sm">
            {rev.target ? "選んだ記録の相殺を全額戻し、相手側は後に割り当てた分から同じ額を戻します。" : "この相殺で有効な額を、双方すべて戻します。"}
            差引額は変わりません。
          </p>
          <ul className="mb-4 flex flex-col gap-2">
            {rev.preview.lines.map((l) => (
              <li key={l.debtId} className="rounded-xl border border-border bg-field p-3 text-sm">
                <p className="font-semibold">{l.title}（返す人 {l.debtorName}）</p>
                <p>残額 {formatYen(l.remainingBefore)} → <strong>{formatYen(l.remainingAfter)}</strong>（{formatYen(l.amount)} 戻る）</p>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setRev(null)} className="min-h-12 rounded-xl border border-border bg-surface px-4 font-semibold">やめる</button>
            <button type="button" onClick={confirmReversal} disabled={busy} className="min-h-12 rounded-xl bg-danger px-4 font-semibold text-white disabled:opacity-60">{busy ? "処理中…" : "取り消す"}</button>
          </div>
        </Card>
      )}

      {d.reversals.length > 0 && (
        <Card title="取り消しの履歴">
          <ul className="flex flex-col gap-2">
            {d.reversals.map((r) => (
              <li key={r.id} className="rounded-xl border border-border bg-field p-3 text-sm">
                <p><strong>{formatYen(r.amount)}</strong> を取り消し <span className="text-xs text-muted">{fmtDateTime(r.executedAt)} ・ {r.executedByName}</span></p>
                <p className="text-xs text-muted">{r.lines.map((l) => `${l.title} ${formatYen(l.amount)}`).join(" / ")}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
