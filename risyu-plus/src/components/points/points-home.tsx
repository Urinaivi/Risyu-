"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Who } from "@/components/people";
import { Button, Card, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { formatYen } from "@/lib/money-calc";
import { InboxCards, TicketsModal, type Inbox } from "./tickets";

type Day = { date: string; state: "cleared" | "missed" | "today" | "future"; cleared: boolean };
type Home = {
  today: string; weekStart: string; goal: { dailyLimit: number | null; weeklyLimit: number | null } | null;
  todayCleared: boolean; streak: number; points: number; nextAward: number; week: Day[];
  partner: { id: string; nickname: string; streak: number; todayCleared: boolean; hasGoal: boolean; goal: { dailyLimit: number | null; weeklyLimit: number | null } | null; points: number } | null;
  weekBonus: number; weekChecks: { weekStart: string; weekEnd: string; goal: { dailyLimit: number | null; weeklyLimit: number | null }; cleared: boolean | null }[];
  isAdmin: boolean; inbox: Inbox;
};
type LedgerItem = { id: string; kind: "earn" | "adjust" | "spend" | "refund"; amount: number; balanceAfter: number; forDate: string | null; note: string; createdAt: string };

const WD = ["月", "火", "水", "木", "金", "土", "日"];
const pt = (n: number) => `${n.toLocaleString("ja-JP")}ポイント`;
const signed = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("ja-JP")}`;
const KIND: Record<LedgerItem["kind"], string> = { earn: "獲得", adjust: "修正", spend: "消費", refund: "返還" };
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

function History() {
  const [data, setData] = useState<{ points: number; items: LedgerItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<{ points: number; items: LedgerItem[] }>("GET", "/api/points/ledger").then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else setError(r.message);
    });
    return () => { alive = false; };
  }, []);
  if (error) return <ErrorText message={error} />;
  if (!data) return <p className="text-sm text-muted">読み込み中…</p>;
  return (
    <div>
      <p className="mb-3 rounded-2xl bg-accent-soft p-3 text-center text-sm">いまの残高 <img src="/gacha/ui/point.png" alt="" className="mx-1 inline-block h-6 w-6 object-contain align-middle" /><b className="text-lg text-primary">{pt(data.points)}</b></p>
      {data.items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">まだ履歴はありません。クリアするとポイントがたまります</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.items.map((i) => (
            <li key={i.id} className="rounded-2xl border border-border bg-field p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-primary">{KIND[i.kind]}</span>
                <b className={i.amount > 0 ? "text-primary" : "text-danger"}>{signed(i.amount)}ポイント</b>
              </div>
              <p className="mt-1 break-words">{i.note}</p>
              <p className="mt-0.5 text-xs text-muted">{new Date(i.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}・残高 {pt(i.balanceAfter)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GoalForm({ onSaved }: { onSaved: (h: Home) => void }) {
  const [daily, setDaily] = useState("");
  const [weekly, setWeekly] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const num = (s: string) => { const t = s.replace(/[,\s]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)); return t === "" ? null : /^\d{1,9}$/.test(t) ? Number(t) : NaN; };
    const d = num(daily), w = num(weekly);
    if (Number.isNaN(d) || Number.isNaN(w)) { setError("金額は数字（円）で入力してください"); return; }
    if (d === null || w === null) { setError("1日の上限と、1週間の上限の、両方を入力してください"); return; }
    setBusy(true); setError(null);
    const r = await callApi<Home>("POST", "/api/points/goal", { dailyLimit: d, weeklyLimit: w });
    setBusy(false);
    if (r.ok) onSaved(r.data); else setError(r.message);
  }
  return (
    <form onSubmit={save}>
      <p className="mb-3 text-sm">今週の節約目標を決めましょう。<b>一度決めると、今週は変えられません。</b></p>
      <ErrorText message={error} />
      <Field label="1日の支出の上限（円）・必須"><input name="dailyLimit" inputMode="numeric" className={inputClass} value={daily} placeholder="例：1000" onChange={(e) => setDaily(e.target.value)} /></Field>
      <Field label="1週間の支出の上限（円）・必須"><input name="weeklyLimit" inputMode="numeric" className={inputClass} value={weekly} placeholder="例：7000" onChange={(e) => setWeekly(e.target.value)} /></Field>
      <p className="mb-3 text-xs text-muted">1日と1週間の、両方が必要です。週が終わったら、1週間の目標をクリアできたか確認して、クリアなら週間ボーナスがもらえます。</p>
      <Button type="submit" busy={busy}>この目標で始める</Button>
    </form>
  );
}

export function PointsHome() {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [tickets, setTickets] = useState(false);

  const load = useCallback(async () => {
    const r = await callApi<Home>("GET", "/api/points/home");
    if (r.ok) { setHome(r.data); setError(null); } else setError(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function clear(cleared: boolean) {
    if (busy || !home) return;
    setBusy(true); setError(null); setMsg(null);
    const before = home.points;
    const r = await callApi<Home>("POST", "/api/points/clear", { cleared });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setHome(r.data);
    const diff = r.data.points - before;
    setMsg(cleared ? `クリア！ ${pt(diff)}を獲得しました🎉` : `クリアを取り消しました（${pt(Math.abs(diff))}を戻しました）`);
  }

  async function weekClear(weekStart: string, cleared: boolean) {
    if (busy || !home) return;
    setBusy(true); setError(null); setMsg(null);
    const before = home.points;
    const r = await callApi<Home>("POST", "/api/points/week-clear", { weekStart, cleared });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setHome(r.data);
    const diff = r.data.points - before;
    setMsg(cleared ? `週間目標クリア！ ${pt(diff)}を獲得しました🎉` : `週間目標のクリアを取り消しました（${pt(Math.abs(diff))}を戻しました）`);
  }

  if (!home) return <div className="flex flex-col gap-4"><ErrorText message={error} />{!error && <p className="text-sm text-muted">読み込み中…</p>}</div>;
  const limitText = (g: Home["goal"]) => g ? [g.dailyLimit !== null ? `1日 ${formatYen(g.dailyLimit)}以内` : null, g.weeklyLimit !== null ? `1週間 ${formatYen(g.weeklyLimit)}以内` : null].filter(Boolean).join("・") : "";
  const goalText = home.goal
    ? [home.goal.dailyLimit !== null ? `1日 ${formatYen(home.goal.dailyLimit)}以内` : null, home.goal.weeklyLimit !== null ? `1週間 ${formatYen(home.goal.weeklyLimit)}以内` : null].filter(Boolean).join("・")
    : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-primary">我らのポイカツ</h1>
        <button type="button" onClick={() => setHistory(true)} aria-label="ポイント履歴を開く"
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-sm font-bold text-primary shadow-sm">
          <img src="/gacha/ui/point.png" alt="" className="h-6 w-6 object-contain" />{pt(home.points)}
        </button>
      </div>
      <ErrorText message={error} />
      {msg && <p role="status" className="rounded-2xl bg-accent-soft px-4 py-3 text-sm font-semibold">{msg}</p>}

      <InboxCards inbox={home.inbox} onChanged={(m) => { if (m) setMsg(m); void load(); }} />

      <Card title="今週の目標">
        {goalText ? (
          <p className="text-base font-semibold">{goalText}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">今週の目標は、まだ決まっていません。決めるとクリアできるようになります。</p>
            <Button type="button" onClick={() => setGoalOpen(true)}>今週の目標を決める</Button>
          </div>
        )}
        {goalText && <p className="mt-1 text-xs text-muted">週の途中では変えられません（月曜から日曜が1週間です）</p>}
      </Card>

      <Card title="今日のクリア">
        <p className="mb-3 text-sm">
          {home.todayCleared ? <><img src="/gacha/ui/special-clear.png" alt="" className="mr-2 inline-block h-10 w-10 object-contain align-middle" />今日はクリア済みです。<b>連続 {home.streak} 日</b></> : <>今日の目標を達成できたら、押してね。クリアすると <b>{pt(home.nextAward)}</b></>}
        </p>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Button type="button" busy={busy} disabled={home.todayCleared || !home.goal} onClick={() => clear(true)}>{home.todayCleared ? "クリア済み ✓" : "クリア！"}</Button>
          <Button type="button" variant="ghost" disabled={busy || !home.todayCleared} onClick={() => clear(false)}>取り消し</Button>
        </div>
        {!home.goal && <p className="mt-2 text-xs text-muted">先に今週の目標を決めてください。</p>}
        <p className="mt-3 text-sm">連続クリア <b className="text-lg text-primary">{home.streak}</b> 日</p>
      </Card>

      <Card title="今週の達成状況">
        <ol className="grid grid-cols-7 gap-1.5 text-center" aria-label="今週の達成状況">
          {home.week.map((d, i) => (
            <li key={d.date} className={`flex flex-col items-center gap-1 rounded-2xl border py-2 text-xs ${d.state === "today" ? "border-primary bg-accent-soft" : "border-border bg-field"}`}>
              <span className="font-semibold">{WD[i]}</span>
              <span aria-label={{ cleared: "クリア", missed: "未達成", today: "今日", future: "これから" }[d.state]} className="text-lg leading-none">
                {d.state === "cleared" ? <img src="/gacha/ui/clear.png" alt="" className="mx-auto h-7 w-7 object-contain" /> : d.state === "missed" ? "・" : "　"}
              </span>
              <span className="text-[0.65rem] text-muted">{md(d.date)}</span>
            </li>
          ))}
        </ol>
      </Card>

      {home.weekChecks.length > 0 && (
        <Card title="1週間の目標の確認">
          <p className="mb-3 text-xs text-muted">週が終わったら、1週間の目標をクリアできたか確認します。クリアなら <b>{pt(home.weekBonus)}</b> がもらえます。</p>
          <ul className="flex flex-col gap-3">
            {home.weekChecks.map((w) => (
              <li key={w.weekStart} className="rounded-2xl border border-border bg-field p-3 text-sm">
                <p className="font-bold">{md(w.weekStart)}〜{md(w.weekEnd)}の週</p>
                <p className="mb-2 text-xs text-muted">{w.goal.weeklyLimit !== null ? `1週間 ${formatYen(w.goal.weeklyLimit)}以内` : ""}</p>
                {w.cleared === true ? (
                  <div className="flex items-center justify-between gap-2"><span className="font-bold">クリア済み ✓</span><Button type="button" variant="ghost" busy={busy} onClick={() => weekClear(w.weekStart, false)}>取り消し</Button></div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">{w.cleared === false ? "取り消し済み" : "まだ確認していません"}</span>
                    <Button type="button" busy={busy} onClick={() => weekClear(w.weekStart, true)}>クリアした！</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Button type="button" onClick={() => setTickets(true)}>🎁 ご褒美券</Button>
      {home.isAdmin && (
        <Link href="/points/admin" className="flex min-h-11 items-center justify-center rounded-full border border-border bg-surface px-4 text-sm font-bold text-primary shadow-sm">🛠 ポイカツ管理（管理者）</Link>
      )}

      {home.partner && (
        <Card title="相手の様子">
          <div className="flex items-center justify-between gap-2 text-sm">
            <Who name={home.partner.nickname} />
            <span className="text-right">
              {home.partner.todayCleared ? "今日はクリア済み ✓" : "今日はこれから"}
              <br /><span className="text-xs text-muted">連続 {home.partner.streak} 日・{pt(home.partner.points)}</span>
              <br /><span className="text-xs text-muted">今週の目標：{limitText(home.partner.goal) || "まだ決まっていません"}</span>
            </span>
          </div>
        </Card>
      )}

      <TicketsModal open={tickets} onClose={() => { setTickets(false); void load(); }} points={home.points} onChanged={(m) => { if (m) setMsg(m); void load(); }} />
      <Modal open={history} onClose={() => setHistory(false)} title="ポイント履歴">{history && <History />}</Modal>
      <Modal open={goalOpen} onClose={() => setGoalOpen(false)} title="今週の目標">
        {goalOpen && <GoalForm onSaved={(h) => { setHome(h); setGoalOpen(false); setMsg("今週の目標を決めました。がんばろう！"); }} />}
      </Modal>
    </div>
  );
}
