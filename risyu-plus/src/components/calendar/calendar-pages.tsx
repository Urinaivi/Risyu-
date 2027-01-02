"use client";
import { Who, usePeople } from "@/components/people";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { DISCLAIMER, type CycleInfo } from "@/lib/cycle-calc";
import { addDays, diffDays, shiftMonth, weekday } from "@/lib/date";
import { todayJst } from "@/components/money/use-money";
import { CyclePartnerView } from "./cycle-partner";

type Memo = { id: string; date: string; body: string; createdByName: string; mine: boolean; version: number };
type Period = { id: string; start: string; end: string | null; version: number };
type Spotting = { id: string; date: string };
type Detail = { date: string; flow: "heavy" | "normal" | "light" | null; irritability: number | null; symptoms: string[] };
const FLOW_LABEL = { heavy: "多い", normal: "普通", light: "少ない" } as const;
const SYMPTOM_LABEL: Record<string, string> = { headache: "頭痛", cramps: "腹痛", backache: "腰痛", tired: "だるい" };
type CalendarData = {
  month: string; from: string; to: string; today: string; canEdit: boolean;
  memos: Memo[]; periods: Period[]; spotting: Spotting[]; details: Detail[]; cycle: CycleInfo; averagePeriod: number | null;
};
type CycleData = {
  today: string; canEdit: boolean; periods: Period[]; spotting: Spotting[]; cycle: CycleInfo; averagePeriod: number | null;
};

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const ymd = (s: string) => `${s.slice(0, 4)}/${md(s)}`;
const dayLabel = (s: string) => `${ymd(s)}（${WEEK[weekday(s)]}）`;

function Disclaimer() {
  return <p className="rounded-xl bg-accent-soft/60 px-3 py-2 text-xs leading-relaxed">{DISCLAIMER}</p>;
}

/** その日が予測のどれに当たるか。実績の記録とは別に、点線などで区別して表示する。 */
function predictedMarks(day: string, cycle: CycleInfo, avgPeriod: number | null) {
  const out = { period: false, ovulation: false, fertile: false };
  if (cycle.status === "none" || !cycle.nextStart) return out;
  const len = avgPeriod ?? 5;
  out.period = day >= cycle.nextStart && day < addDays(cycle.nextStart, len);
  out.ovulation = day === cycle.ovulation;
  out.fertile = !!cycle.fertile && day >= cycle.fertile.from && day <= cycle.fertile.to;
  return out;
}

// ---------- カレンダー ----------
export function CalendarView() {
  const [month, setMonth] = useState(() => todayJst().slice(0, 7));
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async (m: string) => {
    const r = await callApi<CalendarData>("GET", `/api/calendar?month=${m}`);
    if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
  }, []);

  useEffect(() => {
    let alive = true;
    callApi<CalendarData>("GET", `/api/calendar?month=${month}`).then((r) => {
      if (!alive) return;
      if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
    });
    return () => { alive = false; };
  }, [month]);

  const days = data ? Array.from({ length: 42 }, (_, i) => addDays(data.from, i)) : [];
  const today = data?.today ?? todayJst();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-primary">カレンダー</h1>
        <Link href="/cycle" className="text-sm text-accent-strong underline">生理の記録と予測 →</Link>
      </div>
      <ErrorText message={error} />
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <button type="button" aria-label="前の月" className="min-h-11 min-w-11 rounded-xl border border-border" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <strong aria-live="polite">{month.slice(0, 4)}年{Number(month.slice(5))}月</strong>
          <button type="button" aria-label="次の月" className="min-h-11 min-w-11 rounded-xl border border-border" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">
          {WEEK.map((w) => <div key={w}>{w}</div>)}
        </div>
        {!data ? <p className="py-8 text-center text-sm text-muted">読み込み中…</p> : (
          <div className="mt-1 grid grid-cols-7 gap-1">
            {days.map((d) => {
              const inMonth = d.slice(0, 7) === month;
              const memoCount = data.memos.filter((m) => m.date === d).length;
              const period = data.periods.some((p) => d >= p.start && d <= (p.end ?? today));
              const spot = data.spotting.some((s) => s.date === d);
              const pred = predictedMarks(d, data.cycle, data.averagePeriod);
              const q = data.cycle.uncertain ? "？" : "";
              const label = [
                dayLabel(d),
                period && "生理の記録", spot && "不正出血・少量出血の記録", memoCount > 0 && `メモ${memoCount}件`,
                pred.period && `生理予定の目安${q}`, pred.ovulation && `排卵予定日の目安${q}`, pred.fertile && `妊娠しやすい時期の目安${q}`,
              ].filter(Boolean).join("、");
              return (
                <button key={d} type="button" onClick={() => setSelected(d)} aria-label={label} aria-pressed={selected === d}
                  className={[
                    "relative flex min-h-14 flex-col items-center rounded-lg border p-1 text-sm",
                    inMonth ? "" : "opacity-40",
                    period ? "bg-accent text-white" : pred.fertile ? "bg-fertile" : "bg-field",
                    pred.period ? "border-2 border-dashed border-accent-strong" : "border-border",
                    d === today ? "ring-2 ring-primary" : "",
                    selected === d ? "outline outline-2 outline-offset-1 outline-accent-strong" : "",
                  ].join(" ")}>
                  <span>{Number(d.slice(8))}</span>
                  <span className="flex h-4 items-center gap-0.5 text-[11px] leading-none" aria-hidden="true">
                    {memoCount > 0 && <span>♥</span>}
                    {spot && <span>●</span>}
                    {pred.ovulation && <span>◎{q}</span>}
                    {!pred.ovulation && pred.fertile && q && <span>{q}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted">
          <li>♥ メモあり</li>
          <li><span className="rounded bg-accent px-1 text-white">色</span> 生理の記録</li>
          <li>● 不正出血・少量出血</li>
          <li><span className="rounded border-2 border-dashed border-accent-strong px-1">点線</span> 生理予定の目安</li>
          <li>◎ 排卵予定日の目安</li>
          <li><span className="rounded bg-fertile px-1">薄い紫</span> 妊娠しやすい時期の目安</li>
        </ul>
        {data && data.cycle.uncertain && <p className="mt-2 text-xs text-muted">「？」は、周期のばらつきなどで目安の信頼性が低いことを表します。</p>}
        {data && data.cycle.status === "none" && <p className="mt-2 text-xs text-muted">生理の記録がまだ少ないため、予測は表示していません。</p>}
        {data && data.cycle.status === "reference" && <p className="mt-2 text-xs text-muted">記録が少ないため、予測は参考値です。</p>}
        <div className="mt-3"><Disclaimer /></div>
      </Card>
      {data && selected && (
        <DayPanel key={selected} day={selected} data={data} onChanged={() => load(month)} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

// ---------- 日付を選んだときの詳細 ----------
function DayPanel({ day, data, onChanged, onClose }: { day: string; data: CalendarData; onChanged: () => void; onClose: () => void }) {
  const memos = data.memos.filter((m) => m.date === day);
  const period = data.periods.find((p) => day >= p.start && day <= (p.end ?? data.today));
  const spot = data.spotting.find((s) => s.date === day);
  const pred = predictedMarks(day, data.cycle, data.averagePeriod);
  const [body, setBody] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => ReturnType<typeof callApi>, after?: () => void) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    after?.();
    onChanged();
  }
  const future = day > data.today;

  return (
    <Card title={dayLabel(day)}>
      <ErrorText message={error} />
      <div className="mb-4 flex flex-col gap-1 text-sm">
        {period && <p>生理の記録があります（この日を含む {md(period.start)}〜{period.end ? md(period.end) : "継続中"}）</p>}
        {spot && <p>不正出血・少量出血の記録があります</p>}
        {pred.period && <p>生理予定の目安の日です{data.cycle.uncertain ? "（？）" : ""}</p>}
        {pred.ovulation && <p>排卵予定日の目安です{data.cycle.uncertain ? "（？）" : ""}</p>}
        {pred.fertile && <p>妊娠しやすい時期の目安です{data.cycle.uncertain ? "（？）" : ""}。避妊や妊娠の判定には使えません。</p>}
        {!period && !spot && !pred.period && !pred.ovulation && !pred.fertile && <p className="text-muted">この日の生理に関する記録はありません。</p>}
      </div>

      <h3 className="mb-2 text-sm font-semibold">メモ</h3>
      {memos.length === 0 && <p className="mb-2 text-sm text-muted">メモはありません。</p>}
      <ul className="mb-3 flex flex-col gap-2">
        {memos.map((m) => (
          <li key={m.id} className="rounded-xl border border-border bg-field p-3 text-sm">
            {editId === m.id ? (
              <>
                <textarea className={inputClass} rows={2} value={editBody} onChange={(e) => setEditBody(e.target.value)} aria-label="メモの内容" />
                <p className="mb-2 text-right text-xs text-muted">{Array.from(editBody.trim()).length} / 100</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="ghost" onClick={() => setEditId(null)}>やめる</Button>
                  <Button type="button" busy={busy} onClick={() => run(() => callApi("PATCH", `/api/memos/${m.id}`, { body: editBody, expectedVersion: m.version }), () => setEditId(null))}>保存</Button>
                </div>
              </>
            ) : (
              <>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className="mt-1 text-xs text-muted">作成：<Who name={m.createdByName} size="xs" /></p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button type="button" variant="ghost" onClick={() => { setEditId(m.id); setEditBody(m.body); }}>編集</Button>
                  <ConfirmButton label="削除" message="このメモを削除します。元に戻せません。" confirmLabel="削除する" busy={busy}
                    onConfirm={() => run(() => callApi("DELETE", `/api/memos/${m.id}`))} />
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); run(() => callApi("POST", "/api/memos", { date: day, body }), () => setBody("")); }}>
        <Field label="メモを追加" hint={`${Array.from(body.trim()).length} / 100 文字`}>
          <textarea className={inputClass} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <Button type="submit" busy={busy} disabled={Array.from(body.trim()).length === 0 || Array.from(body.trim()).length > 100}>追加する</Button>
      </form>

      <PeriodDay day={day} data={data} future={future} spot={spot} busy={busy} run={run} />
      <div className="mt-4"><Button type="button" variant="ghost" onClick={onClose}>閉じる</Button></div>
    </Card>
  );
}

// ---------- 生理の記録と予測 ----------
export function CycleView() {
  const { partner } = usePeople();
  const partnerName = partner?.nickname;
  const [data, setData] = useState<CycleData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const r = await callApi<CycleData>("GET", "/api/cycle");
    if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
  }, []);
  useEffect(() => {
    let alive = true;
    callApi<CycleData>("GET", "/api/cycle").then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);

  if (!data) return <div className="flex flex-col gap-4"><ErrorText message={error} /><p className="text-sm text-muted">読み込み中…</p></div>;
  if (!data.canEdit) return <CyclePartnerView today={data.today} cycle={data.cycle} periods={data.periods} averagePeriod={data.averagePeriod} partnerName={partnerName} />;
  const c = data.cycle;
  const q = c.uncertain ? "？" : "";

  return (
    <div className="flex flex-col gap-4">
      <Link href="/calendar" className="text-sm text-accent-strong underline">← カレンダー</Link>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-primary">生理の記録と予測</h1>
        {data.canEdit && (
          <button type="button" onClick={() => setAdding(true)} aria-label="生理の記録を追加する"
            className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-primary-text shadow-sm">＋ 追加</button>
        )}
      </div>
      <ErrorText message={error} />
      <Disclaimer />
      {!data.canEdit && <p className="text-xs text-muted">このページは閲覧のみです（記録の変更は管理者だけができます）。</p>}

      <Card title="次の予測">
        {c.status === "none" ? (
          <p className="text-sm">記録がまだ足りないため、予測は表示していません。開始日を3回分以上記録すると、参考値が表示されます。</p>
        ) : (
          <>
            <p className="mb-2 inline-block rounded-full bg-accent-soft px-3 py-1 text-xs">
              {c.status === "reference" ? "参考値（記録が少ない）" : "通常表示"}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">次の生理予定日{q}</dt>
              <dd>{c.nextStart ? dayLabel(c.nextStart) : "—"}{c.nextRange && c.nextRange.from !== c.nextRange.to && `（${md(c.nextRange.from)}〜${md(c.nextRange.to)}ごろ）`}</dd>
              <dt className="text-muted">排卵予定日の目安{q}</dt>
              <dd>{c.ovulation ? dayLabel(c.ovulation) : "—"}</dd>
              <dt className="text-muted">妊娠しやすい時期の目安{q}</dt>
              <dd>{c.fertile ? `${md(c.fertile.from)}〜${md(c.fertile.to)}` : "—"}</dd>
              <dt className="text-muted">平均の周期</dt>
              <dd>{c.averageCycle}日（最短{c.shortest}日・最長{c.longest}日）</dd>
              <dt className="text-muted">平均の生理期間</dt>
              <dd>{data.averagePeriod ? `${data.averagePeriod}日` : "終了日の記録がまだありません"}</dd>
            </dl>
            {c.overdueDays > 0 && <p className="mt-2 text-sm font-medium">予定日を{c.overdueDays}日過ぎています。予測は自動では更新されません。</p>}
            {c.uncertain && (
              <div className="mt-3 rounded-xl border border-border bg-field p-3 text-sm">
                <p className="font-medium">「？」の理由</p>
                <ul className="ml-4 mt-1 list-disc">{c.uncertainReasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            )}
          </>
        )}
        {c.notices.length > 0 && (
          <ul className="mt-3 rounded-xl bg-accent-soft/60 p-3 text-sm">{c.notices.map((n) => <li key={n}>{n}</li>)}</ul>
        )}
        {c.cycles.length > 0 && (
          <div className="mt-3">
            <button type="button" className="text-sm text-accent-strong underline" aria-expanded={showChecks} onClick={() => setShowChecks(!showChecks)}>
              計算に使った周期を確認する
            </button>
            {showChecks && (
              <table className="mt-2 w-full text-sm">
                <thead><tr className="text-left text-xs text-muted"><th>開始日</th><th>次の開始日</th><th>日数</th><th>計算</th></tr></thead>
                <tbody>
                  {[...c.cycles].reverse().map((e) => (
                    <tr key={e.from} className="border-t border-border">
                      <td>{ymd(e.from)}</td><td>{ymd(e.to)}</td><td>{e.days}日</td><td>{e.excluded ? "除外" : "使用"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>

      <Modal open={adding} onClose={() => setAdding(false)} title="生理の記録を追加">
        {adding && <AddPeriod today={data.today} hasOpen={data.periods.some((p) => p.end === null)} onDone={() => { setAdding(false); void load(); }} />}
      </Modal>

      <Card title="生理の記録">
        {data.periods.length === 0 && <p className="text-sm text-muted">まだ記録がありません。</p>}
        <ul className="flex flex-col gap-2">
          {data.periods.map((p) => <PeriodRow key={p.id} p={p} canEdit={data.canEdit} today={data.today} onDone={load} />)}
        </ul>
      </Card>

      <Card title="不正出血・少量出血の記録">
        <p className="mb-2 text-xs text-muted">予測の計算には使いません。</p>
        {data.spotting.length === 0 && <p className="text-sm text-muted">記録はありません。</p>}
        <ul className="flex flex-col gap-2">
          {data.spotting.map((s) => <SpottingRow key={s.id} s={s} canEdit={data.canEdit} onDone={load} />)}
        </ul>
      </Card>
    </div>
  );
}

function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => ReturnType<typeof callApi>, after?: () => void) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    after?.();
    onDone();
  }
  return { busy, error, run };
}

function AddPeriod({ today, hasOpen, onDone }: { today: string; hasOpen: boolean; onDone: () => void }) {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const { busy, error, run } = useAction(onDone);
  return (
    <div>
      <ErrorText message={error} />
      {hasOpen && <p className="mb-3 text-xs text-muted">終了日が空の記録があります。新しい記録を追加する前に、その記録の終了日を入れてください。</p>}
      <Field label="開始日"><input type="date" className={inputClass} value={start} max={today} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field label="終了日（続いている場合は空のまま）"><div className="flex items-center gap-2"><input type="date" className={inputClass} value={end} max={today} min={start} onChange={(e) => setEnd(e.target.value)} />{end && <button type="button" onClick={() => setEnd("")} className="min-h-11 shrink-0 rounded-full border border-border bg-field px-4 text-sm font-semibold">なしにする</button>}</div></Field>
      <ConfirmButton variant="primary" label="追加する" confirmLabel="記録する" busy={busy} message={`${start || "（日付未入力）"}からの生理を記録します。`}
        onConfirm={() => run(() => callApi("POST", "/api/periods", { start, end: end || null }), () => setEnd(""))} />
    </div>
  );
}

function PeriodRow({ p, canEdit, today, onDone }: { p: Period; canEdit: boolean; today: string; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(p.start);
  const [end, setEnd] = useState(p.end ?? "");
  const { busy, error, run } = useAction(onDone);
  const days = p.end ? diffDays(p.start, p.end) + 1 : null;
  return (
    <li className="rounded-xl border border-border bg-field p-3 text-sm">
      <ErrorText message={error} />
      {editing ? (
        <>
          <Field label="開始日"><input type="date" className={inputClass} value={start} max={today} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="終了日（空なら継続中）"><div className="flex items-center gap-2"><input type="date" className={inputClass} value={end} max={today} min={start} onChange={(e) => setEnd(e.target.value)} />{end && <button type="button" onClick={() => setEnd("")} className="min-h-11 shrink-0 rounded-full border border-border bg-field px-4 text-sm font-semibold">なしにする</button>}</div></Field>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>やめる</Button>
            <ConfirmButton variant="primary" label="保存" confirmLabel="保存する" busy={busy} message="この記録を修正します。予測も計算し直されます。"
              onConfirm={() => run(() => callApi("PATCH", `/api/periods/${p.id}`, { start, end: end || null, expectedVersion: p.version }), () => setEditing(false))} />
          </div>
        </>
      ) : (
        <>
          <p>{ymd(p.start)} 〜 {p.end ? ymd(p.end) : "（継続中）"}{days && `（${days}日間）`}</p>
          {canEdit && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(true)}>修正</Button>
              <ConfirmButton label="削除" confirmLabel="削除する" busy={busy} message="この記録を削除します。元に戻せません。予測も計算し直されます。"
                onConfirm={() => run(() => callApi("DELETE", `/api/periods/${p.id}`))} />
            </div>
          )}
        </>
      )}
    </li>
  );
}

function SpottingRow({ s, canEdit, onDone }: { s: Spotting; canEdit: boolean; onDone: () => void }) {
  const { busy, error, run } = useAction(onDone);
  return (
    <li className="rounded-xl border border-border bg-field p-3 text-sm">
      <ErrorText message={error} />
      <p>{dayLabel(s.date)}</p>
      {canEdit && (
        <div className="mt-2">
          <ConfirmButton label="削除" confirmLabel="削除する" busy={busy} message="この記録を削除します。元に戻せません。"
            onConfirm={() => run(() => callApi("DELETE", `/api/spotting/${s.id}`))} />
        </div>
      )}
    </li>
  );
}

// ---------- 生理の日ごとの記録：生理スイッチと、その日の詳細（量・イライラ度・体調） ----------
function PeriodDay({ day, data, future, spot, busy, run }: {
  day: string; data: CalendarData; future: boolean; spot: Spotting | undefined; busy: boolean;
  run: (fn: () => ReturnType<typeof callApi>, after?: () => void) => Promise<void>;
}) {
  const isPeriod = data.periods.some((p) => day >= p.start && day <= (p.end ?? data.today));
  const det = data.details.find((x) => x.date === day);
  const [flow, setFlow] = useState<Detail["flow"]>(det?.flow ?? null);
  const [irr, setIrr] = useState(det?.irritability ?? 0);
  const [sym, setSym] = useState<string[]>(det?.symptoms ?? []);
  const save = (on: boolean) => run(() => callApi("PUT", "/api/period-days", { date: day, on, flow: on ? flow : null, irritability: on ? irr : null, symptoms: on ? sym : [] }));

  if (!data.canEdit) {
    return (
      <div className="mt-5 border-t border-border pt-3 text-sm">
        <p className="mb-1 text-xs text-muted">生理の記録は閲覧のみです。</p>
        {isPeriod && det && (
          <ul className="flex flex-col gap-0.5">
            {det.flow && <li>量：{FLOW_LABEL[det.flow]}</li>}
            {det.irritability !== null && <li>イライラ度：{det.irritability}%</li>}
            {det.symptoms.length > 0 && <li>体調：{det.symptoms.map((x) => SYMPTOM_LABEL[x]).join("・")}</li>}
          </ul>
        )}
      </div>
    );
  }
  return (
    <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">生理の記録（管理者のみ）</h3>
      {future ? <p className="text-xs text-muted">未来の日付には生理の記録は入れられません。</p> : (
        <>
          <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-accent-soft/50 px-3">
            <span className="text-sm font-bold">この日は生理の日</span>
            <input type="checkbox" role="switch" aria-label="生理スイッチ" className="h-6 w-11 cursor-pointer accent-[var(--accent)]" checked={isPeriod} disabled={busy} onChange={(e) => save(e.target.checked)} />
          </label>
          {isPeriod && (
            <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
              <div role="group" aria-label="量">
                <p className="mb-1 text-sm font-medium">量</p>
                <div className="grid grid-cols-3 gap-2">
                  {(["heavy", "normal", "light"] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={flow === k} onClick={() => setFlow(flow === k ? null : k)}
                      className={`min-h-11 rounded-xl border text-sm font-semibold ${flow === k ? "border-primary bg-accent-soft" : "border-border bg-field"}`}>{FLOW_LABEL[k]}</button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="mb-1 flex justify-between text-sm font-medium"><span>イライラ度</span><b>{irr}%</b></span>
                <input type="range" min={0} max={100} step={5} value={irr} onChange={(e) => setIrr(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
              </label>
              <div role="group" aria-label="体調">
                <p className="mb-1 text-sm font-medium">体調</p>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(SYMPTOM_LABEL).map(([k, v]) => (
                    <button key={k} type="button" aria-pressed={sym.includes(k)} onClick={() => setSym(sym.includes(k) ? sym.filter((x) => x !== k) : [...sym, k])}
                      className={`min-h-11 rounded-xl border text-sm font-semibold ${sym.includes(k) ? "border-primary bg-accent-soft" : "border-border bg-field"}`}>{v}</button>
                  ))}
                </div>
              </div>
              <Button type="button" busy={busy} onClick={() => save(true)}>この日の詳細を保存</Button>
            </div>
          )}
          {!spot && (
            <ConfirmButton variant="ghost" label="不正出血・少量出血を記録する" confirmLabel="記録する" busy={busy}
              message="この日を「不正出血・少量出血」として記録します。生理の予測には使いません。"
              onConfirm={() => run(() => callApi("POST", "/api/spotting", { date: day }))} />
          )}
          {spot && (
            <ConfirmButton label="不正出血・少量出血の記録を削除する" confirmLabel="削除する" busy={busy}
              message="この日の記録を削除します。元に戻せません。"
              onConfirm={() => run(() => callApi("DELETE", `/api/spotting/${spot.id}`))} />
          )}
        </>
      )}
    </div>
  );
}
