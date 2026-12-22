"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";

type Item = { id: string; name: string; description: string; cost: number; released: boolean };
type Proposal = { id: string; proposerName: string; name: string; description: string; amount: number | null; status: "pending" | "approved" | "rejected"; createdAt: string; decidedAt: string | null };
type Overview = { catalog: Item[]; proposals: Proposal[] };
type Clears = { users: { id: string; nickname: string; points: number }[]; days: { date: string; cleared: Record<string, boolean>; earned: Record<string, number> }[] };

const pt = (n: number) => `${n.toLocaleString("ja-JP")}ポイント`;
const mdw = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return `${m}/${dd}（${"日月火水木金土"[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}）`; };
/** 全角の数字も受け付ける */
const num = (s: string) => { const t = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s]/g, ""); return /^\d+$/.test(t) ? Number(t) : NaN; };

// ---------- 券の追加・編集・承認で使うフォーム ----------
function ItemForm({ initial, submitLabel, showRelease, onSubmit, onCancel }: {
  initial: { name: string; description: string; cost: string; released: boolean }; submitLabel: string; showRelease: boolean;
  onSubmit: (v: { name: string; description: string; cost: number; released: boolean }) => Promise<string | null>; onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const cost = num(v.cost);
    if (!Number.isFinite(cost) || cost < 1) { setError("必要なポイントを、1以上の数字で入力してください"); return; }
    setBusy(true); setError(null);
    const err = await onSubmit({ name: v.name, description: v.description, cost, released: v.released });
    setBusy(false);
    if (err) setError(err);
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="ご褒美券の名前（30文字まで）"><input name="name" className={inputClass} value={v.name} maxLength={30} required onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="ご褒美の内容（300文字まで）"><textarea name="description" rows={4} className={inputClass} value={v.description} maxLength={300} required onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <Field label="必要なポイント"><input name="cost" inputMode="numeric" className={inputClass} value={v.cost} onChange={(e) => setV({ ...v, cost: e.target.value })} /></Field>
      {showRelease && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" name="released" className="h-5 w-5" checked={v.released} onChange={(e) => setV({ ...v, released: e.target.checked })} />
          公開する（チェックを外すと、交換の候補に出ません）
        </label>
      )}
      <ErrorText message={error} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>キャンセル</Button>
        <Button type="submit" busy={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

// ---------- ご褒美券管理 ----------
function CatalogTab({ data, reload, say }: { data: Overview; reload: () => Promise<void>; say: (m: string) => void }) {
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [deciding, setDeciding] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = data.proposals.filter((p) => p.status === "pending");
  const decided = data.proposals.filter((p) => p.status !== "pending").slice(0, 10);

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>, msg: string) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (r.ok) { say(msg); await reload(); } else setError(r.message ?? "うまくいきませんでした");
  }
  async function save(v: { name: string; description: string; cost: number; released: boolean }) {
    const r = editing === "new"
      ? await callApi("POST", "/api/points/admin/catalog", v)
      : await callApi("PUT", `/api/points/admin/catalog/${(editing as Item).id}`, v);
    if (!r.ok) return r.message;
    const wasNew = editing === "new";
    setEditing(null); say(wasNew ? "ご褒美券を追加しました" : "ご褒美券を変更しました"); await reload();
    return null;
  }
  async function approve(v: { name: string; description: string; cost: number }) {
    const r = await callApi("POST", `/api/points/admin/proposals/${deciding!.id}/approve`, v);
    if (!r.ok) return r.message;
    setDeciding(null); say("承認して、公開中のご褒美券にしました"); await reload();
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      <ErrorText message={error} />
      <Card title={`ご褒美案（承認待ち ${pending.length}件）`}>
        {pending.length === 0 ? <p className="text-sm text-muted">承認待ちのご褒美案はありません。</p> : (
          <ul className="flex flex-col gap-3">
            {pending.map((p) => (
              <li key={p.id} className="rounded-2xl border border-border bg-field p-3">
                <p className="font-bold">{p.name}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{p.description}</p>
                <p className="mt-1 text-xs text-muted">{p.proposerName}さんの案{p.amount !== null && `・かかる金額 ${p.amount.toLocaleString("ja-JP")}円`}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button type="button" onClick={() => setDeciding(p)}>承認する</Button>
                  <ConfirmButton label="見送る" message="このご褒美案を見送ります。よろしいですか？" confirmLabel="見送る" busy={busy}
                    onConfirm={() => void run(() => callApi("POST", `/api/points/admin/proposals/${p.id}/reject`, {}), "ご褒美案を見送りました")} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {decided.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">これまでの判断</summary>
            <ul className="flex flex-col gap-1 text-muted">
              {decided.map((p) => <li key={p.id}>{p.status === "approved" ? "承認" : "見送り"}：{p.name}（{p.proposerName}さん）</li>)}
            </ul>
          </details>
        )}
      </Card>

      <Card title="ご褒美券の一覧">
        <ul className="flex flex-col gap-3">
          {data.catalog.map((c) => (
            <li key={c.id} className="rounded-2xl border border-border bg-field p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-bold">{c.name}</p>
                <p className="shrink-0 text-sm font-bold text-primary">{pt(c.cost)}</p>
              </div>
              <p className="mt-1 text-sm">{c.description}</p>
              <p className="mt-1 text-xs font-semibold">{c.released ? "公開中" : "公開前（交換の候補に出ません）"}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button type="button" variant="ghost" onClick={() => setEditing(c)}>編集する</Button>
                <ConfirmButton label="削除する" message="この券を一覧から消します。すでに交換された券は、そのまま使えます。" confirmLabel="削除する" busy={busy}
                  onConfirm={() => void run(() => callApi("DELETE", `/api/points/admin/catalog/${c.id}`), "ご褒美券を削除しました")} />
              </div>
            </li>
          ))}
          {data.catalog.length === 0 && <li className="text-sm text-muted">ご褒美券がありません。追加してください。</li>}
        </ul>
        <div className="mt-3"><Button type="button" onClick={() => setEditing("new")}>＋ ご褒美券を追加する</Button></div>
      </Card>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "ご褒美券を追加" : "ご褒美券を編集"}>
        {editing !== null && (
          <ItemForm submitLabel="保存する" showRelease onCancel={() => setEditing(null)} onSubmit={save}
            initial={editing === "new" ? { name: "", description: "", cost: "", released: true } : { name: editing.name, description: editing.description, cost: String(editing.cost), released: editing.released }} />
        )}
      </Modal>
      <Modal open={deciding !== null} onClose={() => setDeciding(null)} title="ご褒美案を承認">
        {deciding && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">必要なポイントを決めて承認すると、公開中のご褒美券になります。内容は直せます。</p>
            <ItemForm submitLabel="承認して公開する" showRelease={false} onCancel={() => setDeciding(null)}
              onSubmit={(v) => approve({ name: v.name, description: v.description, cost: v.cost })}
              initial={{ name: deciding.name, description: deciding.description, cost: "", released: true }} />
          </div>
        )}
      </Modal>
    </div>
  );
}

// ---------- クリア判定管理 ----------
function ClearsTab({ say }: { say: (m: string) => void }) {
  const [data, setData] = useState<Clears | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    callApi<Clears>("GET", "/api/points/admin/clears").then((r) => { if (!alive) return; if (r.ok) setData(r.data); else setError(r.message); });
    return () => { alive = false; };
  }, []);
  async function set(userId: string, name: string, day: string, cleared: boolean) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi<Clears>("POST", "/api/points/admin/clears", { userId, day, cleared });
    setBusy(false);
    if (r.ok) { setData(r.data); say(`${name}さんの${mdw(day)}を「${cleared ? "クリア" : "未達成"}」に直しました。ポイントは自動で計算し直しました`); } else setError(r.message);
  }
  if (!data) return <>{error ? <ErrorText message={error} /> : <p className="text-sm text-muted">読み込み中…</p>}</>;
  return (
    <div className="flex flex-col gap-4">
      <ErrorText message={error} />
      <p className="text-sm text-muted">直近5週間ぶんです。直すと、ポイントは自動で増減します（ポイントそのものは直接変えられません）。</p>
      <div className="grid grid-cols-2 gap-2">
        {data.users.map((u) => (
          <div key={u.id} className="rounded-2xl border border-border bg-surface p-3 text-center">
            <p className="text-sm font-semibold">{u.nickname}</p>
            <p className="text-lg font-bold text-primary">{pt(u.points)}</p>
          </div>
        ))}
      </div>
      <ul className="flex flex-col gap-2">
        {data.days.map((d) => (
          <li key={d.date} className="rounded-2xl border border-border bg-surface p-3">
            <p className="mb-2 text-sm font-bold">{mdw(d.date)}</p>
            <div className="grid grid-cols-2 gap-2">
              {data.users.map((u) => {
                const on = d.cleared[u.id];
                return (
                  <div key={u.id} className="flex flex-col gap-1">
                    <ConfirmButton variant="primary" busy={busy}
                      label={`${u.nickname}：${on ? "クリア" : "・ 未達成"}`}
                      message={`${u.nickname}さんの${mdw(d.date)}を「${on ? "未達成" : "クリア"}」に直します。ポイントは自動で計算し直されます。`}
                      confirmLabel={on ? "未達成にする" : "クリアにする"}
                      onConfirm={() => void set(u.id, u.nickname, d.date, !on)} />
                    <span className="text-center text-xs text-muted">{d.earned[u.id] ? `${d.earned[u.id] > 0 ? "+" : "−"}${Math.abs(d.earned[u.id]).toLocaleString("ja-JP")}ポイント` : "—"}</span>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BonusSetting({ say }: { say: (m: string | null) => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<{ weekBonus: number }>("GET", "/api/points/admin/week-bonus").then((r) => { if (alive && r.ok) setV(String(r.data.weekBonus)); });
    return () => { alive = false; };
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = num(v);
    if (!Number.isFinite(n)) { setError("ポイントは数字で入力してください"); return; }
    setBusy(true); setError(null);
    const r = await callApi<{ weekBonus: number }>("PUT", "/api/points/admin/week-bonus", { points: n });
    setBusy(false);
    if (r.ok) say(`週間ボーナスを ${pt(r.data.weekBonus)} にしました（これから付く分から変わります）`); else setError(r.message);
  }
  return (
    <Card title="週間ボーナスのポイント">
      <form onSubmit={save} className="flex flex-col gap-3" noValidate>
        <p className="text-xs text-muted">1週間の目標をクリアしたときに付くポイントです。すでに付いた分は変わりません。</p>
        <ErrorText message={error} />
        <Field label="ポイント"><input name="weekBonus" inputMode="numeric" className={inputClass} value={v} onChange={(e) => setV(e.target.value)} /></Field>
        <Button type="submit" busy={busy}>保存する</Button>
      </form>
    </Card>
  );
}

export function PointsAdmin() {
  const [tab, setTab] = useState<"catalog" | "clears">("catalog");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await callApi<Overview>("GET", "/api/points/admin");
    if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-primary">ポイカツ管理</h1>
        <Link href="/points" className="flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-bold">← 戻る</Link>
      </div>
      <div role="tablist" className="grid grid-cols-2 gap-2">
        {([["catalog", "ご褒美券管理"], ["clears", "クリア判定管理"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setMsg(null); }}
            className={`min-h-11 rounded-full border px-3 text-sm font-bold ${tab === k ? "border-primary bg-primary text-primary-text" : "border-border bg-surface"}`}>{label}</button>
        ))}
      </div>
      {msg && <p role="status" className="rounded-2xl bg-accent-soft px-4 py-3 text-sm font-semibold">{msg}</p>}
      {error && !data && <ErrorText message={error} />}
      {tab === "catalog" && data && <CatalogTab data={data} reload={load} say={setMsg} />}
      {tab === "clears" && <ClearsTab say={setMsg} />}
      {tab === "clears" && <BonusSetting say={setMsg} />}
      {!data && !error && tab === "catalog" && <p className="text-sm text-muted">読み込み中…</p>}
    </div>
  );
}
