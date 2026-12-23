"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CELLS, ROUNDS, SHOW_MS, STEP_MS, hitPoints, type Hit } from "@/lib/gacha/minigame";
import { playSfx } from "@/lib/sfx";

type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
type State = {
  today: string; tickets: number; used: number; left: number; max: number; best: number | null; winBonus: number; maxPlayTickets: number;
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number;
};
type Started = { playId: string; targets: number[] };
type Finished = { score: number; tickets: number; best: number; balance: number };
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const OUT = { win: "勝ち 🎉", lose: "負け", tie: "引き分け", none: "—" } as const;

/** ミニゲーム「ほしキャッチ」：光ったマスをすばやくタッチ！ふたりで点数を競って、ガチャチケットをゲット */
export function MiniGameView() {
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [play, setPlay] = useState<Started | null>(null);
  const [fin, setFin] = useState<Finished | null>(null);
  const load = useCallback(async () => {
    const r = await callApi<State>("GET", "/api/gacha/minigame");
    if (r.ok) { setSt(r.data); setErr(null); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function start() {
    if (busy) return;
    setBusy(true); setErr(null); setFin(null);
    const r = await callApi<Started>("POST", "/api/gacha/minigame/start", {});
    setBusy(false);
    if (r.ok) setPlay(r.data); else { setErr(r.message); void load(); }
  }

  if (play) return <Game play={play} onDone={(f) => { setPlay(null); setFin(f); void load(); }} onError={(m) => { setPlay(null); setErr(m); void load(); }} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-primary">🎮 ほしキャッチ</h1>
        <Link href="/gacha" className="flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-bold">← ガチャへ</Link>
      </div>
      <ErrorText message={err} />
      {fin && (
        <div role="status" className="gacha-pop rounded-3xl border-2 border-[#ffd37a] bg-[#fff8e6] p-5 text-center">
          <p className="text-sm font-bold text-muted">今回の点数</p>
          <p className="text-4xl font-extrabold text-primary">{fin.score}<span className="text-base"> 点</span></p>
          <p className="mt-1 text-sm font-bold">{fin.tickets > 0 ? `🎫 チケット ＋${fin.tickets} 枚ゲット！` : "チケットは、40点で1枚。つぎはがんばろう！"}</p>
          <p className="text-xs text-muted">今日の自己ベスト {fin.best} 点</p>
        </div>
      )}
      {st && (
        <>
          <Card title="ルール">
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              <li>光ったマスを、すばやくタッチ！（全部で {ROUNDS} 回・早いほど高得点）</li>
              <li>1日 {st.max} 回まで。点数が 40 点ごとに、チケット1枚（1回で最大 {st.maxPlayTickets} 枚）</li>
              <li>ふたりは、同じ並びで遊びます。<b>その日の自己ベストが高いほうが勝ち</b>で、あしたチケット <b>{st.winBonus} 枚</b>（引き分けはふたりとも）</li>
            </ul>
          </Card>
          <Card title="今日">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">あなたの自己ベスト</p><p className="text-2xl font-extrabold">{st.best ?? "—"}<span className="text-xs"> 点</span></p><p className="text-xs text-muted">のこり {st.left} 回</p></div>
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">{st.partner?.nickname ?? "相手"}の自己ベスト</p><p className="text-2xl font-extrabold">{st.partner?.best ?? "—"}<span className="text-xs"> 点</span></p><p className="text-xs text-muted">{st.partner ? (st.partner.played > 0 ? `${st.partner.played} 回あそんだ` : "まだあそんでいません") : ""}</p></div>
            </div>
            {st.settled > 0 && <p role="status" className="mt-3 rounded-xl bg-[#fff8e6] px-3 py-2 text-sm font-bold">🏆 きのうまでの勝ちボーナス ＋{st.settled} 枚をもらいました！</p>}
            <div className="mt-4"><Button type="button" busy={busy} disabled={st.left <= 0} onClick={start}>{st.left > 0 ? "あそぶ！" : "今日はおしまい（また明日）"}</Button></div>
            <p className="mt-2 text-center text-xs text-muted">いまのチケット：{st.tickets.toLocaleString("ja-JP")} 枚</p>
          </Card>
          {st.partner && (
            <Card title={`対戦成績（直近）　あなた ${st.wins.me} 勝 ー ${st.partner.nickname} ${st.wins.partner} 勝`}>
              {st.results.length === 0 ? <p className="text-sm text-muted">まだ、勝負がついた日はありません。</p> : (
                <ul className="flex flex-col gap-1 text-sm">
                  {st.results.map((r) => (
                    <li key={r.day} className="flex items-center justify-between gap-2 border-b border-border py-2">
                      <span className="text-muted">{md(r.day)}</span>
                      <span>{r.me ?? "—"} 対 {r.partner ?? "—"}</span>
                      <span className="font-bold">{OUT[r.outcome]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
      {!st && !err && <p className="text-sm text-muted">読み込み中…</p>}
    </div>
  );
}

function Game({ play, onDone, onError }: { play: Started; onDone: (f: Finished) => void; onError: (m: string) => void }) {
  const [count, setCount] = useState(3);
  const [lit, setLit] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [pop, setPop] = useState<{ cell: number; n: number; pts: number } | null>(null);
  const hits = useRef<Hit[]>([]);
  const t0 = useRef(0);
  const got = useRef(new Set<number>());
  const finished = useRef(false);

  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [count]);

  useEffect(() => {
    if (count > 0) return;
    t0.current = performance.now();
    const id = setInterval(async () => {
      const el = performance.now() - t0.current;
      if (el >= ROUNDS * STEP_MS) {
        if (finished.current) return;
        finished.current = true; clearInterval(id); setLit(null);
        const r = await callApi<Finished>("POST", "/api/gacha/minigame/finish", { playId: play.playId, hits: hits.current });
        if (r.ok) { playSfx(r.data.tickets > 0 ? "fanfare" : "ok"); onDone(r.data); } else onError(r.message);
        return;
      }
      const i = Math.floor(el / STEP_MS);
      setRound(i);
      setLit(el - i * STEP_MS < SHOW_MS && !got.current.has(i) ? play.targets[i] : null);
    }, 30);
    return () => clearInterval(id);
  }, [count, play, onDone, onError]);

  function tap(cell: number, at: number) {
    if (count > 0 || finished.current) return;
    const el = at - t0.current;
    const i = Math.floor(el / STEP_MS);
    const ms = el - i * STEP_MS;
    if (i < ROUNDS && ms < SHOW_MS && cell === play.targets[i] && !got.current.has(i)) {
      got.current.add(i);
      hits.current.push({ i, cell, ms: Math.round(ms) });
      const pts = hitPoints(ms);
      setScore((s) => s + pts); setLit(null); setPop({ cell, n: i, pts });
      playSfx("pop");
    }
  }

  return (
    <div className="flex min-h-[70vh] flex-col items-center gap-4 select-none">
      <div className="flex w-full items-center justify-between text-sm font-bold">
        <span>{Math.min(round + 1, ROUNDS)} / {ROUNDS}</span>
        <span className="text-xl text-primary">{score} 点</span>
      </div>
      <div className="relative grid w-full max-w-xs touch-manipulation grid-cols-3 gap-3">
        {Array.from({ length: CELLS }, (_, c) => (
          <button key={c} type="button" aria-label={`マス${c + 1}`} onPointerDown={(e) => { e.preventDefault(); tap(c, e.timeStamp); }}
            className={`relative flex aspect-square items-center justify-center rounded-2xl border-2 text-3xl transition-transform ${lit === c ? "scale-105 border-[#ffd37a] bg-[#fff3c4] shadow-[0_0_14px_#ffd37a]" : "border-border bg-surface"}`}>
            {lit === c && <span aria-hidden>⭐</span>}
            {pop?.cell === c && <span key={pop.n} aria-hidden className="av-fx pointer-events-none absolute -top-1 text-sm font-extrabold text-primary">+{pop.pts}</span>}
          </button>
        ))}
        {count > 0 && (
          <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-surface/85 text-6xl font-extrabold text-primary">{count}</div>
        )}
      </div>
      <p className="text-xs text-muted">{count > 0 ? "じゅんびしてね…" : "光った ⭐ をタッチ！"}</p>
    </div>
  );
}
