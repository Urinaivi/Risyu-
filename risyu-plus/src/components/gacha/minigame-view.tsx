"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import { CATCH, TIMING, barPos, comboBonus, hitPoints, type GameKey, type Hit, type Stop } from "@/lib/gacha/minigame";
import { playSfx } from "@/lib/sfx";
import type { BaristaState } from "@/lib/gacha/barista-types";
import type { MjState } from "@/lib/gacha/mahjong-types";

type DayResult = { day: string; me: number | null; partner: number | null; outcome: "win" | "lose" | "tie" | "none" };
type GameInfo = { key: GameKey; label: string; icon: string; rule: string; used: number; left: number; best: number | null; high: number | null; partnerHigh: number | null; perTicket: number; maxTickets: number };
type State = {
  today: string; tickets: number; max: number; best: number | null; winBonus: number; games: GameInfo[];
  partner: { nickname: string; best: number | null; played: number } | null;
  results: DayResult[]; wins: { me: number; partner: number }; settled: number;
};
type Started = {
  playId: string; game: GameKey;
  catch?: { rounds: number; stepMs: number; showMs: number; cells: number; targets: number[]; decoys: (number | null)[] };
  memory?: { cells: number; seq: number[]; showMs: number; gapMs: number };
  timing?: { rounds: { period: number; center: number; half: number }[] };
};
type Finished = { score: number; tickets: number; best: number; balance: number; game: GameKey; prevHigh: number; newHigh: boolean };
type Done = { onDone: (f: Finished) => void; onError: (m: string) => void };
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const OUT = { win: "勝ち 🎉", lose: "負け", tie: "引き分け", none: "—" } as const;

/** ミニゲーム「ほしキャッチ」：光ったマスをすばやくタッチ！ふたりで点数を競って、ガチャチケットをゲット */
export function MiniGameView({ isAdmin = false }: { isAdmin?: boolean }) {
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [play, setPlay] = useState<Started | null>(null);
  const [fin, setFin] = useState<Finished | null>(null);
  const [ba, setBa] = useState<BaristaState | null>(null);
  const [mj, setMj] = useState<MjState | null>(null);
  const load = useCallback(async () => {
    const r = await callApi<State>("GET", "/api/gacha/minigame");
    if (r.ok) { setSt(r.data); setErr(null); if (r.data.settled > 0) showTicketGet(r.data.settled, "勝ちボーナス"); } else setErr(r.message);
    const b = await callApi<BaristaState>("GET", "/api/gacha/barista");
    if (b.ok) { setBa(b.data); if (b.data.settled > 0) showTicketGet(b.data.settled, "バリスタの勝ちボーナス"); }
    const m = await callApi<MjState>("GET", "/api/gacha/mahjong");
    if (m.ok) setMj(m.data);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function start(game: GameKey) {
    if (busy) return;
    setBusy(true); setErr(null); setFin(null);
    const r = await callApi<Started>("POST", "/api/gacha/minigame/start", { game });
    setBusy(false);
    if (r.ok) setPlay(r.data); else { setErr(r.message); void load(); }
  }

  if (play) {
    const done = { onDone: (f: Finished) => { setPlay(null); setFin(f); if (f.tickets > 0) showTicketGet(f.tickets, "ミニゲーム"); void load(); }, onError: (m: string) => { setPlay(null); setErr(m); void load(); } };
    return play.game === "catch" ? <CatchGame play={play} {...done} /> : play.game === "memory" ? <MemoryGame play={play} {...done} /> : <TimingGame play={play} {...done} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-primary">🎮 ミニゲーム</h1>
        <div className="flex items-center gap-2">
          {isAdmin && <Link href="/gacha/minigame/admin" className="flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-bold">⚙️ 管理</Link>}
          <Link href="/gacha" className="flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-bold">← ガチャへ</Link>
        </div>
      </div>
      <ErrorText message={err} />
      {fin && (() => {
        const g = st?.games.find((x) => x.key === fin.game);
        const stars = g ? Math.min(3, Math.floor((fin.score / Math.max(1, g.perTicket * g.maxTickets)) * 3 + 0.0001)) : 0;
        return (
          <div role="status" className="gacha-pop rounded-3xl border-2 border-[#ffd37a] bg-[#fff8e6] p-5 text-center">
            {fin.newHigh && <p className="mb-1 text-lg font-extrabold text-[#d6336c]">🏆 ハイスコア更新！</p>}
            <p className="text-sm font-bold text-muted">{g?.icon} {g?.label} の点数</p>
            <p className="text-5xl font-extrabold text-primary">{fin.score}<span className="text-base"> 点</span></p>
            <p className="my-1 text-2xl" aria-label={`星${stars}つ`}>{"★".repeat(stars)}<span className="text-[#ddd]">{"★".repeat(3 - stars)}</span></p>
            <p className="mt-1 text-sm font-bold">{fin.tickets > 0 ? `🎫 チケット ＋${fin.tickets} 枚ゲット！` : "あと少しでチケット！ つぎはがんばろう！"}</p>
            <p className="text-xs text-muted">今日の自己ベスト {fin.best} 点／これまでのハイスコア {Math.max(fin.prevHigh, fin.score)} 点</p>
          </div>
        );
      })()}
      {ba && (
        <Card title="☕ バリスタEveryday">
          <p className="text-sm">お客さんのお話をきいて、ぴったりのコーヒーを作ろう。1回に1人、1日 {ba.maxPlays} 回まで。ランクが上がると、新しい材料が使えるよ。</p>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">ランク</p><p className="text-lg font-extrabold">{ba.rank}</p></div>
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">あなたの最高</p><p className="text-lg font-extrabold">{ba.high ?? "—"}<span className="text-xs"> 点</span></p></div>
            <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">{ba.partner?.nickname ?? "相手"}の最高</p><p className="text-lg font-extrabold">{ba.partnerHigh ?? "—"}<span className="text-xs"> 点</span></p></div>
          </div>
          <p className="mt-2 text-xs text-muted">今日の最高 {ba.best ?? "—"} 点（その日の最高の満足度で勝負）／のこり {ba.left} 回</p>
          <Link href="/gacha/minigame/barista" className="mt-3 flex min-h-12 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-text">{ba.play ? "つづきから接客する" : ba.left > 0 ? "あそぶ！" : "今日はおしまい（図鑑・成績を見る）"}</Link>
        </Card>
      )}
      {mj && (
        <Card title="🀄 ふたり麻雀">
          <p className="text-sm">{mj.partner ?? "あいて"}と、それぞれのスマホで対戦！二人打ちの麻雀です。遊ぶとチケット {mj.cfg.playTickets} 枚、勝つとさらに {mj.cfg.winTickets} 枚。1日 {mj.cfg.maxGames} 回まで。</p>
          {mj.game?.status === "waiting" && mj.game.me === 1 && <p className="mt-2 rounded-xl bg-accent-soft p-2 text-sm font-bold">💬 {mj.game.names[0]}さんが待っています！</p>}
          <p className="mt-2 text-xs text-muted">通算 {mj.stats.wins}勝 / {mj.stats.plays}戦　今日のこり {mj.left} 回</p>
          <Link href="/gacha/minigame/mahjong" className="mt-3 flex min-h-12 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-text">{mj.game && mj.game.status !== "waiting" ? "対戦のつづきへ" : mj.left > 0 ? "あそぶ！" : "今日はおしまい"}</Link>
        </Card>
      )}
      {st && (
        <>
          <Card title="ルール">
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              <li>ゲームは3種類。それぞれ、1日 {st.max} 回まで遊べます（点数に応じて、チケットがもらえます）</li>
              <li>ふたりは、同じ問題で遊びます。<b>その日の「ゲームごとの自己ベスト」の合計が高いほうが勝ち</b>で、あしたチケット <b>{st.winBonus} 枚</b>（引き分けはふたりとも）</li>
            </ul>
          </Card>
          <Card title="今日">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">あなたの合計</p><p className="text-2xl font-extrabold">{st.best ?? "—"}<span className="text-xs"> 点</span></p></div>
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">{st.partner?.nickname ?? "相手"}の合計</p><p className="text-2xl font-extrabold">{st.partner?.best ?? "—"}<span className="text-xs"> 点</span></p><p className="text-xs text-muted">{st.partner ? (st.partner.played > 0 ? `${st.partner.played} 回あそんだ` : "まだあそんでいません") : ""}</p></div>
            </div>
            {st.settled > 0 && <p role="status" className="mt-3 rounded-xl bg-[#fff8e6] px-3 py-2 text-sm font-bold">🏆 きのうまでの勝ちボーナス ＋{st.settled} 枚をもらいました！</p>}
            <p className="mt-2 text-center text-xs text-muted">いまのチケット：{st.tickets.toLocaleString("ja-JP")} 枚</p>
          </Card>
          {st.games.map((g) => (
            <Card key={g.key} title={`${g.icon} ${g.label}`}>
              <p className="text-sm">{g.rule}</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">あなたのハイスコア</p><p className="text-lg font-extrabold">{g.high ?? "—"}<span className="text-xs"> 点</span></p></div>
                <div className="rounded-xl bg-accent-soft/60 p-2"><p className="text-[11px] text-muted">{st.partner?.nickname ?? "相手"}のハイスコア</p><p className="text-lg font-extrabold">{g.partnerHigh ?? "—"}<span className="text-xs"> 点</span></p></div>
              </div>
              <p className="mt-2 text-xs text-muted">{g.perTicket}点ごとにチケット1枚（1回で最大 {g.maxTickets} 枚）／今日の自己ベスト {g.best ?? "—"} 点／のこり {g.left} 回</p>
              <div className="mt-3"><Button type="button" busy={busy} disabled={g.left <= 0} onClick={() => start(g.key)}>{g.left > 0 ? "あそぶ！" : "今日はおしまい（また明日）"}</Button></div>
            </Card>
          ))}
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


/** 3つのゲームの共通：開始前の3・2・1 */
function useCountdown() {
  const [count, setCount] = useState(3);
  useEffect(() => { playSfx(count > 0 ? "count" : "go"); if (count <= 0) return; const t = setTimeout(() => setCount((c) => c - 1), 1000); return () => clearTimeout(t); }, [count]);
  return count;
}
const Count = ({ n }: { n: number }) => n > 0 ? <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-surface/85 text-6xl font-extrabold text-primary">{n}</div> : null;
const Header = ({ left, score }: { left: string; score?: number }) => (
  <div className="flex w-full items-center justify-between text-sm font-bold"><span>{left}</span>{score !== undefined && <span className="text-xl text-primary">{score} 点</span>}</div>
);
async function sendFinish(body: Record<string, unknown>, onDone: (f: Finished) => void, onError: (m: string) => void) {
  const r = await callApi<Finished>("POST", "/api/gacha/minigame/finish", body);
  if (r.ok) { playSfx(r.data.newHigh ? "record" : r.data.tickets > 0 ? "fanfare" : "ok"); onDone(r.data); } else onError(r.message);
}

// ---- ほしキャッチ：光った⭐だけタッチ。💣は減点 ----
function CatchGame({ play, onDone, onError }: { play: Started } & Done) {
  const c = play.catch!;
  const count = useCountdown();
  const [lit, setLit] = useState<{ t: number; d: number | null } | null>(null);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [pop, setPop] = useState<{ cell: number; n: number; pts: number } | null>(null);
  const [combo, setCombo] = useState(0);
  const [shake, setShake] = useState(0);
  const lastHit = useRef(-9);
  const comboN = useRef(0);
  const hits = useRef<Hit[]>([]);
  const t0 = useRef(0);
  const used = useRef(new Set<number>());
  const finished = useRef(false);
  useEffect(() => {
    if (count > 0) return;
    t0.current = performance.now();
    const id = setInterval(() => {
      const el = performance.now() - t0.current;
      if (el >= c.rounds * c.stepMs) {
        if (finished.current) return;
        finished.current = true; clearInterval(id); setLit(null);
        void sendFinish({ playId: play.playId, hits: hits.current }, onDone, onError);
        return;
      }
      const i = Math.floor(el / c.stepMs);
      setRound(i);
      setLit(el - i * c.stepMs < c.showMs && !used.current.has(i) ? { t: c.targets[i], d: c.decoys[i] } : null);
    }, 30);
    return () => clearInterval(id);
  }, [count, c, play.playId, onDone, onError]);
  function tap(cell: number, at: number) {
    if (count > 0 || finished.current) return;
    const el = at - t0.current, i = Math.floor(el / c.stepMs), ms = el - i * c.stepMs;
    if (i >= c.rounds || ms >= c.showMs || used.current.has(i)) return;
    if (cell === c.targets[i]) {
      used.current.add(i); hits.current.push({ i, cell, ms: Math.round(ms) });
      comboN.current = lastHit.current === i - 1 ? comboN.current + 1 : 1; lastHit.current = i; setCombo(comboN.current);
      const pts = hitPoints(ms) + comboBonus(comboN.current); setScore((s) => s + pts); setLit(null); setPop({ cell, n: i, pts }); playSfx(comboN.current >= 3 ? "combo" : "pop");
    } else if (cell === c.decoys[i]) {
      used.current.add(i); hits.current.push({ i, cell, ms: Math.round(ms) });
      setScore((s) => Math.max(0, s - CATCH.DECOY_PENALTY)); setLit(null); setPop({ cell, n: i, pts: -CATCH.DECOY_PENALTY }); comboN.current = 0; lastHit.current = -9; setCombo(0); setShake((x) => x + 1); playSfx("bomb");
    }
  }
  return (
    <div className="flex min-h-[70vh] flex-col items-center gap-4 select-none">
      <Header left={`${Math.min(round + 1, c.rounds)} / ${c.rounds}`} score={score} />
      <div className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-accent-soft"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(Math.min(round + 1, c.rounds) / c.rounds) * 100}%` }} /></div>
      <p className="h-6 text-center text-sm font-extrabold text-[#d6336c]" aria-live="polite">{combo >= 2 ? `🔥 ${combo} コンボ！ (+${comboBonus(combo)})` : ""}</p>
      <div key={shake} className={`relative grid w-full max-w-xs touch-manipulation ${shake > 0 ? "mg-shake" : ""} grid-cols-3 gap-3`}>
        {Array.from({ length: c.cells }, (_, k) => (
          <button key={k} type="button" aria-label={`マス${k + 1}`} onPointerDown={(e) => { e.preventDefault(); tap(k, e.timeStamp); }}
            className={`relative flex aspect-square items-center justify-center rounded-2xl border-2 text-3xl transition-transform ${lit?.t === k ? "mg-in border-[#ffd37a] bg-[#fff3c4] shadow-[0_0_14px_#ffd37a]" : lit?.d === k ? "mg-in border-[#b6a4e0] bg-[#ece6fa]" : "border-border bg-surface"}`}>
            {lit?.t === k && <span aria-hidden>⭐</span>}
            {lit?.d === k && <span aria-hidden>💣</span>}
            {pop?.cell === k && <span key={pop.n} aria-hidden className={`mg-rise pointer-events-none absolute -top-1 z-[5] text-base font-extrabold ${pop.pts > 0 ? "text-primary" : "text-[#c0392b]"}`}>{pop.pts > 0 ? "+" : ""}{pop.pts}</span>}
          </button>
        ))}
        <Count n={count} />
      </div>
      <p className="text-xs text-muted">{count > 0 ? "じゅんびしてね…" : "光った ⭐ をタッチ！ 💣 はさわらない！"}</p>
    </div>
  );
}

const MEM_COL = ["#ffd1dc", "#ffe0b3", "#fff3b0", "#c9f0c4", "#bfe6f5", "#d6cff7", "#f7c6e8", "#d0f0e8", "#ffd9c9"];
const MEM_EMO = ["🌸", "🍊", "🌟", "🍀", "💧", "🔮", "🍇", "🐟", "🍑"];

// ---- おぼえてタップ：光った順番をおぼえて、同じ順にタッチ ----
function MemoryGame({ play, onDone, onError }: { play: Started } & Done) {
  const m = play.memory!;
  const count = useCountdown();
  const [level, setLevel] = useState(1);
  const [phase, setPhase] = useState<"show" | "input" | "end">("show");
  const [flash, setFlash] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [bad, setBad] = useState<number | null>(null);
  const [okN, setOkN] = useState(0);   // いま何個、正しくタッチしたか
  const taps = useRef<number[]>([]);
  const idx = useRef(0);
  const lv = useRef(1);
  const sent = useRef(false);
  const finish = useCallback(() => {
    if (sent.current) return; sent.current = true; setPhase("end");
    void sendFinish({ playId: play.playId, taps: taps.current }, onDone, onError);
  }, [play.playId, onDone, onError]);
  useEffect(() => {
    if (count > 0 || phase !== "show") return;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let k = 0; k < level; k++) {
      timers.push(setTimeout(() => { if (alive) { setFlash(m.seq[k]); playSfx("step"); } }, 700 + k * (m.showMs + m.gapMs)));
      timers.push(setTimeout(() => { if (alive) setFlash(null); }, 700 + k * (m.showMs + m.gapMs) + m.showMs));
    }
    timers.push(setTimeout(() => { if (alive) { idx.current = 0; setPhase("input"); } }, 700 + level * (m.showMs + m.gapMs)));
    return () => { alive = false; timers.forEach(clearTimeout); };
  }, [count, phase, level, m]);
  function tap(cell: number) {
    if (phase !== "input") return;
    taps.current.push(cell); setFlash(cell); setTimeout(() => setFlash(null), 150);
    if (cell !== m.seq[idx.current]) { setBad(cell); playSfx("miss"); setTimeout(finish, 700); setPhase("end"); return; }
    playSfx("pop"); idx.current++; setOkN(idx.current);
    if (idx.current === lv.current) {
      setScore((s) => s + lv.current * 10);
      if (lv.current >= m.seq.length) { setTimeout(finish, 500); setPhase("end"); return; }
      playSfx("levelup"); lv.current++; setLevel(lv.current); setOkN(0); setPhase("show");
    }
  }
  return (
    <div className="flex min-h-[70vh] flex-col items-center gap-4 select-none">
      <Header left={`だんかい ${level} / ${m.seq.length}`} score={score} />
      <div className="flex gap-1" aria-hidden>{Array.from({ length: m.seq.length }, (_, k) => <span key={k} className={`h-2 w-5 rounded-full ${k < level ? "bg-primary" : "bg-accent-soft"}`} />)}</div>
      <div className="relative grid w-full max-w-xs touch-manipulation grid-cols-3 gap-3">
        {Array.from({ length: m.cells }, (_, k) => (
          <button key={k} type="button" aria-label={`マス${k + 1}`} onPointerDown={(e) => { e.preventDefault(); tap(k); }}
            className={`flex aspect-square items-center justify-center rounded-2xl border-2 text-3xl transition-transform ${bad === k ? "mg-shake border-[#e88]" : flash === k ? "scale-110 border-white shadow-[0_0_18px_#ffb3c8]" : "border-border"}`}
            style={{ background: bad === k ? "#fde" : MEM_COL[k % 9], opacity: flash === k || phase === "input" || bad === k ? 1 : 0.75 }}>
            <span aria-hidden className={flash === k ? "" : "opacity-40"}>{MEM_EMO[k % 9]}</span>
          </button>
        ))}
        <Count n={count} />
      </div>
      <p className="text-xs text-muted">{count > 0 ? "じゅんびしてね…" : phase === "show" ? "光る順番を、よく見て！" : phase === "input" ? `同じ順にタッチ！（${okN} / ${level}）` : "おしまい！"}</p>
    </div>
  );
}

// ---- ぴったりストップ：動くバーを、ねらいの場所で止める ----
function TimingGame({ play, onDone, onError }: { play: Started } & Done) {
  const rounds = play.timing!.rounds;
  const count = useCountdown();
  const [i, setI] = useState(0);
  const [pos, setPos] = useState(0);
  const [score, setScore] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [perfect, setPerfect] = useState(false);
  const stops = useRef<Stop[]>([]);
  const t0 = useRef(0);
  const frozen = useRef(false);
  const sent = useRef(false);
  const startRound = useCallback(() => { t0.current = performance.now(); frozen.current = false; }, []);
  useEffect(() => {
    if (count > 0) return;
    startRound();
    let raf = 0;
    const loop = () => { if (!frozen.current && i < rounds.length) setPos(barPos(performance.now() - t0.current, rounds[i].period)); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [count, i, rounds, startRound]);
  function stop() {
    if (count > 0 || frozen.current || sent.current || i >= rounds.length) return;
    frozen.current = true;
    const ms = Math.min(TIMING.MAX_MS, Math.round(performance.now() - t0.current));
    stops.current.push({ i, ms });
    const r = rounds[i], dist = Math.abs(barPos(ms, r.period) - r.center);
    const ok = dist <= r.half, pts = ok ? 10 + Math.round(15 * (1 - dist / r.half)) : 0;
    setPos(barPos(ms, r.period)); setScore((s) => s + pts);
    setMsg(ok ? (dist <= r.half * 0.25 ? `✨ ぴったり！ +${pts}` : `おしい！ +${pts}`) : "はずれ…"); setPerfect(ok && dist <= r.half * 0.25); playSfx(ok ? (dist <= r.half * 0.25 ? "perfect" : "pop") : "miss");
    setTimeout(() => {
      if (i + 1 >= rounds.length) { sent.current = true; void sendFinish({ playId: play.playId, stops: stops.current }, onDone, onError); }
      else { setMsg(null); setI(i + 1); startRound(); }
    }, 800);
  }
  const r = rounds[Math.min(i, rounds.length - 1)];
  return (
    <div className="flex min-h-[70vh] flex-col items-center gap-4 select-none">
      <Header left={`${Math.min(i + 1, rounds.length)} / ${rounds.length}`} score={score} />
      <div className="relative w-full max-w-xs">
        <div className={`relative h-14 overflow-hidden rounded-2xl border-2 bg-surface ${perfect && msg ? "mg-in border-[#ffd37a] shadow-[0_0_18px_#ffd37a]" : "border-border"}`}>
          <div className="absolute inset-y-0 bg-[#ffe08a]" style={{ left: `${r.center - r.half}%`, width: `${r.half * 2}%` }} />
          <div className="absolute inset-y-0 w-1.5 -translate-x-1/2 rounded bg-primary" style={{ left: `${pos}%` }} />
        </div>
        <Count n={count} />
      </div>
      <p role="status" className={`min-h-6 text-lg font-extrabold ${msg?.startsWith("はずれ") ? "text-muted" : "text-primary"}`}>{msg ?? ""}</p>
      <button type="button" onPointerDown={(e) => { e.preventDefault(); stop(); }} className="h-28 w-full max-w-xs touch-manipulation rounded-3xl bg-primary text-2xl font-extrabold text-primary-text shadow active:translate-y-px">ストップ！</button>
      <p className="text-xs text-muted">{count > 0 ? "じゅんびしてね…" : "黄色いところで、止めよう"}</p>
    </div>
  );
}
