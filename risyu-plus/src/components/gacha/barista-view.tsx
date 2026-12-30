"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { showTicketGet } from "@/lib/gacha/ticket-popup";
import {
  CATALOG, EXT_FOR_BASE, TASTE_KEYS, TASTE_LABEL, TEMP_RANGE, computeTaste, isCold,
  type Category, type Drink, type Grade, type Ops, type Taste,
} from "@/lib/gacha/barista";
import { playSfx } from "@/lib/sfx";
import { AvatarStack } from "./avatar-stack";
import { useAvatars } from "./avatar-data";
import { CANVAS_H, CANVAS_W, type Layer } from "@/lib/gacha/avatar";
import { ArtPad, Gauge, GrindPad } from "./barista-parts";
import type { BaristaResult, BaristaState, PublicPlay } from "@/lib/gacha/barista-types";

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const OUT = { win: "勝ち 🎉", lose: "負け", tie: "引き分け", none: "—" } as const;
const GRADE_COL: Record<Grade, string> = { S: "#d6336c", A: "#e8590c", B: "#2f9e44", C: "#1c7ed6", D: "#868e96" };
const NEW_DRINK = (): Drink => ({ base: "drip", bean: "colombia", grind: "medium", ext: "paper", milk: "none", syrup: "none", topping: "none", art: "none", sugar: 0, extractPos: 50, milkPos: 50, temp: 80 });
/** 横画面のゲーム用ステージ。上に背景の絵（バンド）、その下に操作パネル。縦向きのときは「横にしてね」を出す（縦のままでも遊べる） */
type SceneKind = { src: string; ar: number; cut: number; focusY: number };
const SCENES = {
  counter: { src: "/barista/counter.webp", ar: 1619 / 971, cut: 52, focusY: 0.42 },   // 三人称：カウンターのむこうに、自分のアバター
  cafe: { src: "/barista/cafe.webp", ar: 1672 / 941, cut: 70.5, focusY: 0.57 },       // 一人称：カウンターごしに、お客さん
} satisfies Record<string, SceneKind>;
function Scene({ kind, children }: { kind: keyof typeof SCENES; children: React.ReactNode }) {
  const sc = SCENES[kind];
  const pix = { imageRendering: "pixelated" } as const;
  return (
    <div className="relative w-full overflow-hidden rounded-3xl shadow" style={{ height: "min(44dvh, 46vw)", ["--bh" as string]: "min(44dvh, 46vw)" }}>
      <div className="absolute left-1/2 top-1/2" style={{ width: `max(100%, calc(var(--bh) * ${sc.ar} / 0.5))`, aspectRatio: String(sc.ar), transform: `translate(-50%, -${sc.focusY * 100}%)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sc.src} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none" style={pix} />
        {children}
        {/* カウンターより下は、背景をもう一度かさねる（体の下半分がカウンターでかくれる） */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sc.src} alt="" aria-hidden draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none" style={{ ...pix, clipPath: `inset(${sc.cut}% 0 0 0)` }} />
      </div>
    </div>
  );
}
function MeBehindCounter({ layers }: { layers: Layer[] | null }) {
  if (!layers) return null;
  return <div className="absolute" style={{ left: "50%", top: "25%", height: "42%", aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, transform: "translateX(-50%)" }}><AvatarStack layers={layers} fluid label="わたし" /></div>;
}
function CustomerAtCounter({ sprite, name }: { sprite: number; name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/barista/c${sprite}.png`} alt={name} draggable={false} className="absolute select-none" style={{ left: "50%", top: "44%", height: "46%", transform: "translateX(-50%)", imageRendering: "pixelated" }} />;
}
function Stage({ scene, onExit, children }: { scene: React.ReactNode; onExit?: () => void; children: React.ReactNode }) {
  return (
    <div id="barista-stage" className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-[#ead9cf]">
      <div className="mx-auto flex max-w-4xl flex-col gap-2 px-3 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="relative">
          {scene}
          <div className="absolute left-2 top-2 flex items-start gap-2">
            {onExit && <button type="button" onClick={onExit} className="min-h-11 rounded-full bg-surface/90 px-4 text-sm font-bold shadow">✕ あとで続ける</button>}
          </div>
          <p className="absolute right-2 top-2 hidden rounded-full bg-surface/90 px-3 py-2 text-xs font-bold shadow portrait:block">📱 横向きにすると、あそびやすいよ</p>
        </div>
        {children}
      </div>
    </div>
  );
}
type Phase = "lobby" | "talk" | "craft" | "result";
type Asked = { id: string; q: string; a: string };

export function BaristaView() {
  const router = useRouter();
  const [st, setSt] = useState<BaristaState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("lobby");
  const [play, setPlay] = useState<PublicPlay | null>(null);
  const [asked, setAsked] = useState<Asked[]>([]);
  const [res, setRes] = useState<BaristaResult | null>(null);
  const { data: avs, load: loadAv } = useAvatars();
  useEffect(() => { const t = setTimeout(() => void loadAv(), 0); return () => clearTimeout(t); }, [loadAv]);
  const me: Layer[] | null = avs?.avatars.find((x) => x.isMe)?.layers ?? null;
  const load = useCallback(async () => {
    const r = await callApi<BaristaState>("GET", "/api/gacha/barista");
    if (r.ok) { setSt(r.data); setErr(null); if (r.data.settled > 0) showTicketGet(r.data.settled, "勝ちボーナス"); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function start() {
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await callApi<PublicPlay>("POST", "/api/gacha/barista/start", {});
    setBusy(false);
    if (!r.ok) { setErr(r.message); void load(); return; }
    playSfx("chime"); setPlay(r.data); setAsked(r.data.asked); setPhase("talk");
  }

  const leave = () => { setPhase("lobby"); setErr(null); void load(); };
  const meScene = <Scene kind="counter"><MeBehindCounter layers={me} /></Scene>;
  if (phase === "talk" && play) return <Stage scene={meScene} onExit={leave}><Talk play={play} asked={asked} setAsked={setAsked} onNext={() => { setPhase("craft"); playSfx("whoosh"); }} /></Stage>;
  if (phase === "craft" && play && st) return <Stage scene={<Scene kind="cafe"><CustomerAtCounter sprite={play.customer.sprite} name={play.customer.name} /></Scene>} onExit={leave}><Craft play={play} rank={play.rank} onDone={(r) => { setRes(r); setPhase("result"); void load(); }} onError={setErr} err={err} /></Stage>;
  if (phase === "result" && res) return <Stage scene={meScene}><Result res={res} onHome={() => router.push("/")} onAgain={() => { setPhase("lobby"); setRes(null); setPlay(null); }} /></Stage>;

  return (
    <div className="flex flex-col gap-4">
      <ErrorText message={err} />
      {st && (
        <>
          <Card title="☕ バリスタEveryday">
            <p className="text-sm">お客さんのお話をきいて、ぴったりのコーヒーを作ろう。1回に1人、1日 {st.maxPlays} 回まで。</p>
            <div className="mt-3 rounded-2xl bg-accent-soft/60 p-3 text-center">
              <p className="text-xs text-muted">いまのランク</p>
              <p className="text-xl font-extrabold text-primary">ランク {st.rank}：{st.rankName}</p>
              <div className="mt-2 h-3 overflow-hidden rounded-full bg-surface" aria-hidden><div className="h-full rounded-full bg-primary transition-all" style={{ width: st.rankTo === null ? "100%" : `${Math.min(100, ((st.exp - st.rankFrom) / (st.rankTo - st.rankFrom)) * 100)}%` }} /></div>
              <p className="mt-1 text-xs text-muted">{st.rankTo === null ? "いちばん上のランクです！" : `次のランクまで あと ${st.rankTo - st.exp} 経験値`}</p>
            </div>
            <p className="mt-2 text-center text-xs text-muted">このランクの給料：基本 {st.salary.base} 枚 ＋ 満足度ボーナス（S {st.salary.bonus.S}／A {st.salary.bonus.A}／B {st.salary.bonus.B}／C {st.salary.bonus.C}／D {st.salary.bonus.D}）</p>
            <div className="mt-3"><Button type="button" busy={busy} disabled={st.left <= 0 && !st.play} onClick={start}>{st.play ? "つづきから接客する" : st.left > 0 ? `お客さんを迎える（のこり ${st.left} 回）` : "今日はおしまい（また明日）"}</Button></div>
            <div className="mt-2 flex gap-2">
              <Link href="/gacha/minigame/barista/dex" className="flex min-h-12 flex-1 items-center justify-center rounded-full border border-border text-sm font-bold">📖 図鑑</Link>
              <Link href="/gacha/minigame" className="flex min-h-12 flex-1 items-center justify-center rounded-full border border-border text-sm font-bold">ミニゲーム一覧</Link>
            </div>
          </Card>
          <Card title="今日の成績（その日の最高の満足度で勝負）">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">あなたの最高</p><p className="text-2xl font-extrabold">{st.best ?? "—"}<span className="text-xs"> 点</span></p><p className="text-[11px] text-muted">ハイスコア {st.high ?? "—"}</p></div>
              <div className="rounded-2xl bg-accent-soft/60 p-3"><p className="text-xs text-muted">{st.partner?.nickname ?? "相手"}の最高</p><p className="text-2xl font-extrabold">{st.partner?.best ?? "—"}<span className="text-xs"> 点</span></p><p className="text-[11px] text-muted">ハイスコア {st.partnerHigh ?? "—"}</p></div>
            </div>
            <p className="mt-2 text-center text-xs text-muted">勝った人は、あしたチケット {st.winBonus} 枚（引き分けはふたりとも）／いまのチケット {st.tickets.toLocaleString("ja-JP")} 枚</p>
          </Card>
          {st.partner && (
            <Card title={`対戦成績（直近）　あなた ${st.wins.me} 勝 ー ${st.partner.nickname} ${st.wins.partner} 勝`}>
              {st.results.length === 0 ? <p className="text-sm text-muted">まだ、勝負がついた日はありません。</p> : (
                <ul className="flex flex-col gap-1 text-sm">
                  {st.results.map((r) => (
                    <li key={r.day} className="flex items-center justify-between gap-2 border-b border-border py-2"><span className="text-muted">{md(r.day)}</span><span>{r.me ?? "—"} 対 {r.partner ?? "—"}</span><span className="font-bold">{OUT[r.outcome]}</span></li>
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

// ---- 会話 ----
function Talk({ play, asked, setAsked, onNext }: { play: PublicPlay; asked: Asked[]; setAsked: (a: Asked[]) => void; onNext: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = 3 - asked.length;
  async function ask(id: string) {
    if (busy) return;
    const had = asked.find((a) => a.id === id); if (had) return;
    setBusy(true); setErr(null);
    const r = await callApi<Asked>("POST", "/api/gacha/barista/ask", { playId: play.playId, question: id });
    setBusy(false);
    if (r.ok) { playSfx("pop"); setAsked([...asked, { id: r.data.id, q: r.data.q, a: r.data.a }]); } else setErr(r.message);
  }
  return (
    <div className="grid gap-3 landscape:grid-cols-2">
      <div className="flex flex-col gap-2 rounded-3xl bg-surface/85 p-4 shadow">
        <div className="flex items-center gap-3"><Face sprite={play.customer.sprite} name={play.customer.name} size={56} /><div><p className="text-xs text-muted">お客さん</p><p className="text-xl font-extrabold text-primary">{play.customer.name} さん</p></div></div>
        {play.intro.map((t, i) => <p key={i} className="gacha-pop max-w-[92%] self-start rounded-2xl rounded-tl-sm bg-accent-soft px-4 py-2 text-sm">{t}</p>)}
        {asked.map((a) => (<div key={a.id} className="flex flex-col gap-2"><p className="max-w-[92%] self-end rounded-2xl rounded-tr-sm bg-primary px-4 py-2 text-sm text-primary-text">{a.q}</p><p className="gacha-pop max-w-[92%] self-start rounded-2xl rounded-tl-sm bg-accent-soft px-4 py-2 text-sm">{a.a}</p></div>))}
      </div>
      <div className="flex flex-col gap-2">
        <Card title={`質問する（あと ${left} 回）`}>
          <div className="flex flex-col gap-2">
            {play.questions.filter((q) => !asked.some((a) => a.id === q.id)).map((q) => (
              <button key={q.id} type="button" disabled={left <= 0 || busy} onClick={() => ask(q.id)} className="min-h-12 rounded-2xl border border-border bg-surface px-4 text-left text-sm font-bold disabled:opacity-40">{q.text}</button>
            ))}
          </div>
          <ErrorText message={err} />
        </Card>
        <Button type="button" onClick={onNext}>ドリンクを作る →</Button>
      </div>
    </div>
  );
}

// ---- ドリンク作り（9工程） ----
const STEPS = ["ベース", "コーヒー豆", "挽き方", "抽出方法", "ミルク", "シロップ", "トッピング", "ラテアート", "その他の調整"] as const;
function Craft({ play, rank, onDone, onError, err }: { play: PublicPlay; rank: number; onDone: (r: BaristaResult) => void; onError: (m: string) => void; err: string | null }) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Drink>(NEW_DRINK());
  const [ops, setOps] = useState<Ops>({ grind: 0, art: 0 });
  const [t, setT] = useState({ ext: false, milk: false, art: false });
  const [busy, setBusy] = useState(false);
  const taste = useMemo(() => computeTaste(d), [d]);
  useEffect(() => { if (step > 0) document.getElementById("barista-step")?.scrollIntoView({ block: "start" }); }, [step]);   // 工程が変わったら、その工程のカードの先頭へ（お客さんは、上にスクロールすると見える）
  const set = (p: Partial<Drink>) => setD((x) => ({ ...x, ...p }));
  const cold = isCold(d.base);
  const [lo, hi] = cold ? TEMP_RANGE.cold : TEMP_RANGE.hot;

  function pickBase(id: string) { const exts = EXT_FOR_BASE[id]; const c = id === "cold"; set({ base: id, ext: exts.includes(d.ext) ? d.ext : exts[0], temp: c ? 20 : 80 }); }
  const catOf = ["base", "bean", "grind", "ext", "milk", "syrup", "topping", "art"] as const;
  const cat: Category | null = step < 8 ? catOf[step] : null;
  const items = cat ? CATALOG[cat].filter((x) => (cat === "ext" ? EXT_FOR_BASE[d.base].includes(x.id) : cat === "art" && d.milk === "none" ? x.id === "none" : true)) : [];
  const canNext = (step !== 3 || t.ext) && (step !== 4 || d.milk === "none" || t.milk) && (step !== 7 || d.art === "none" || t.art);
  async function serve() {
    if (busy) return; setBusy(true); onError("");
    const r = await callApi<BaristaResult>("POST", "/api/gacha/barista/finish", { playId: play.playId, drink: d, ops });
    setBusy(false);
    if (r.ok) onDone(r.data); else onError(r.message);
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between rounded-full bg-surface/90 px-4 py-2 text-sm font-bold shadow"><span className="flex items-center gap-2"><Face sprite={play.customer.sprite} name={play.customer.name} size={24} />{play.customer.name} さんのドリンク</span><span className="text-primary">{step + 1} / 9</span></div>
      <div className="flex gap-1" aria-hidden>{STEPS.map((_, i) => <span key={i} className={`h-2 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-white/70"}`} />)}</div>
      <div className="grid items-start gap-2 landscape:grid-cols-[3fr_2fr]">
      <div id="barista-step" className="scroll-mt-2"><Card title={`${step + 1}. ${STEPS[step]}`}>
        {cat && (
          <div className="flex flex-col gap-2">
            {items.map((x) => {
              const locked = x.rank > rank, on = d[cat] === x.id;
              return (
                <button key={x.id} type="button" disabled={locked} onClick={() => { playSfx("tap"); if (cat === "base") pickBase(x.id); else if (cat === "milk") { set({ milk: x.id, art: x.id === "none" ? "none" : d.art }); } else set({ [cat]: x.id } as Partial<Drink>); }}
                  className={`flex min-h-14 items-center gap-3 rounded-2xl border-2 px-3 py-2 text-left ${on ? "border-primary bg-accent-soft" : "border-border bg-surface"} ${locked ? "opacity-45" : ""}`}>
                  <span className="text-2xl" aria-hidden>{locked ? "🔒" : x.emoji}</span>
                  <span className="flex-1"><span className="block text-sm font-bold">{x.name}</span><span className="block text-xs text-muted">{locked ? `ランク${x.rank}で解放` : x.note}</span></span>
                  {on && <span aria-hidden className="text-primary">✔</span>}
                </button>
              );
            })}
            {cat === "art" && d.milk === "none" && <p className="text-xs text-muted">ラテアートには、ミルクが必要です（工程5でミルクを選ぶと、えらべます）。</p>}
          </div>
        )}
        {step === 2 && <div className="mt-4"><GrindPad onChange={(p) => setOps((o) => ({ ...o, grind: p }))} /></div>}
        {step === 3 && <div className="mt-4"><Gauge label="抽出する（ドラッグして、はなす）" left="みじかい（酸っぱい）" right="ながい（苦い）" touched={t.ext} onCommit={(p) => { set({ extractPos: p }); setT((x) => ({ ...x, ext: true })); }} /></div>}
        {step === 4 && d.milk !== "none" && <div className="mt-4"><Gauge label="ミルクを注ぐ（ドラッグして、はなす）" left="すこし" right="たっぷり" touched={t.milk} onCommit={(p) => { set({ milkPos: p }); setT((x) => ({ ...x, milk: true })); }} /></div>}
        {step === 7 && d.art !== "none" && <div className="mt-4"><ArtPad key={d.art} kind={d.art} onResult={(s) => { setOps((o) => ({ ...o, art: s })); setT((x) => ({ ...x, art: true })); }} /></div>}
        {step === 8 && (
          <div className="flex flex-col gap-4">
            <div><p className="mb-1 text-sm font-bold">お砂糖</p><div className="flex gap-2">{(["なし", "ひとつ", "ふたつ"] as const).map((l, i) => <button key={l} type="button" onClick={() => set({ sugar: i as 0 | 1 | 2 })} className={`min-h-12 flex-1 rounded-2xl border-2 text-sm font-bold ${d.sugar === i ? "border-primary bg-accent-soft" : "border-border"}`}>{l}</button>)}</div></div>
            <div><label className="mb-1 block text-sm font-bold" htmlFor="temp">温度：{cold ? "アイス" : "ホット"}（{d.temp < 20 ? "とても冷たい" : d.temp < 46 ? "ひんやり" : d.temp < 65 ? "ぬるめ" : d.temp < 85 ? "あたたかい" : "あつあつ"}）</label>
              <input id="temp" type="range" min={lo} max={hi} value={d.temp} onChange={(e) => set({ temp: Number(e.target.value) })} className="h-10 w-full touch-pan-x" /></div>
          </div>
        )}
      </Card></div>
      <div className="flex flex-col gap-2">
      <Card title="いまのドリンクの味（お客さんには、ひみつの好みがあるよ）"><TasteBars taste={taste} /></Card>
      <ErrorText message={err} />
      <div className="flex gap-2">
        {step > 0 && <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>← もどる</Button>}
        {step < 8 ? <Button type="button" disabled={!canNext} onClick={() => { playSfx("step"); setStep(step + 1); }}>つぎへ →</Button> : <Button type="button" busy={busy} onClick={serve}>☕ お客さんに出す！</Button>}
      </div>
      </div>
      </div>
    </div>
  );
}

function Face({ sprite, name, size }: { sprite: number; name: string; size: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/barista/c${sprite}.png`} alt={name} draggable={false} width={size} height={size} className="shrink-0 select-none object-contain object-top" style={{ imageRendering: "pixelated", width: size, height: size }} />;
}
function TasteBars({ taste, target }: { taste: Taste; target?: Taste }) {
  return (
    <ul className="flex flex-col gap-2">
      {TASTE_KEYS.map((k) => (
        <li key={k} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-2 text-xs">
          <span className="font-bold">{TASTE_LABEL[k]}</span>
          <span className="relative h-3 overflow-hidden rounded-full bg-accent-soft"><span className="absolute inset-y-0 left-0 rounded-full bg-primary transition-all" style={{ width: `${taste[k]}%` }} />{target && <span className="absolute inset-y-0 w-1 bg-[#e8590c]" style={{ left: `calc(${target[k]}% - 2px)` }} title="お客さんの希望" />}</span>
          <span className="text-right tabular-nums">{taste[k]}</span>
        </li>
      ))}
      {target && <li className="text-[11px] text-muted">オレンジの線が、お客さんの希望です</li>}
    </ul>
  );
}

// ---- 結果（仕様の順番：飲む → 感想 → 満足度 → 詳細 → 良い点・改善点 → 経験値 → ランク → チケット → ホームへ） ----
function Result({ res, onHome, onAgain }: { res: BaristaResult; onHome: () => void; onAgain: () => void }) {
  const [n, setN] = useState(0);   // 何番目まで見せたか
  const e = res.eval;
  useEffect(() => {
    if (n >= 7) return;
    const t = setTimeout(() => setN((x) => x + 1), n === 0 ? 1800 : 1300);
    return () => clearTimeout(t);
  }, [n]);
  useEffect(() => {
    if (n === 2) playSfx(e.grade === "S" || e.grade === "A" ? "fanfare" : e.grade === "D" ? "miss" : "ok");
    if (n === 5 && res.exp.rank > res.exp.prevRank) playSfx("levelup");
    if (n === 6) { showTicketGet(res.tickets.total, "バリスタの給料"); if (res.newHigh) playSfx("record"); }
  }, [n, e.grade, res]);
  return (
    <div className="flex flex-col gap-3">
      {n < 7 && <button type="button" onClick={() => setN(7)} className="self-end text-xs text-muted underline">スキップ</button>}
      <div className="text-center"><span className={`inline-block ${n === 0 ? "animate-bounce" : ""}`}>{n === 0 ? <span className="text-6xl" aria-hidden>☕</span> : <Face sprite={res.customer.sprite} name={res.customer.name} size={72} />}</span><p className="text-sm text-muted">{n === 0 ? `${res.customer.name} さんが、ゆっくり飲んでいます…` : res.drinkName}</p></div>
      {n >= 1 && <Card title="お客さんの感想"><div className="flex flex-col gap-2">{e.comment.map((c, i) => <p key={i} className="gacha-pop rounded-2xl bg-accent-soft px-4 py-2 text-sm">{c}</p>)}<p className="text-sm font-bold text-primary">「{e.bye}」</p></div></Card>}
      {n >= 2 && (
        <div className="gacha-pop rounded-3xl border-2 bg-surface p-5 text-center" style={{ borderColor: GRADE_COL[e.grade] }}>
          <p className="text-sm font-bold text-muted">満足度</p>
          <p className="text-6xl font-extrabold" style={{ color: GRADE_COL[e.grade] }}>{e.grade}</p>
          <p className="text-3xl font-extrabold">{e.satisfaction}<span className="text-base"> 点</span></p>
          {res.newHigh && <p className="mt-1 font-extrabold text-[#d6336c]">🏆 ハイスコア更新！</p>}
          <p className="mt-1 text-xs text-muted">今日の最高 {res.best} 点／これまでの最高 {Math.max(res.prevHigh, e.satisfaction)} 点／{res.customer.name}さんは {res.visits} 回目の来店</p>
        </div>
      )}
      {n >= 3 && <Card title="ドリンクの詳細評価"><TasteBars taste={e.taste} target={e.target} />
        <p className="mt-2 text-xs text-muted">希望との一致 {e.scores.match}／組み合わせ {e.scores.balance}／操作 {e.scores.operation}／見た目 {e.scores.art}</p></Card>}
      {n >= 4 && <Card title="良かった点・改善点"><ul className="flex flex-col gap-1 text-sm">{e.good.map((g, i) => <li key={`g${i}`}>👍 {g}</li>)}{e.improve.map((g, i) => <li key={`i${i}`}>💡 {g}</li>)}</ul></Card>}
      {n >= 5 && (
        <Card title="経験値とランク">
          <p className="text-sm">獲得経験値：<b className="text-primary">+{res.exp.gained}</b></p>
          <p className="mt-1 text-sm">いまのランク：<b>ランク {res.exp.rank}（{res.exp.rankName}）</b>{res.exp.to === null ? "　最高ランク！" : `　次まで あと ${res.exp.to - res.exp.total}`}</p>
          {res.exp.rank > res.exp.prevRank && (
            <div className="gacha-pop mt-3 rounded-2xl border-2 border-[#ffd37a] bg-[#fff8e6] p-3 text-center">
              <p className="text-lg font-extrabold text-[#d6336c]">🎉 ランクアップ！ {res.exp.rankName}</p>
              {res.unlocked.length > 0 ? <><p className="mt-1 text-sm font-bold">新しく使えるようになったもの</p><ul className="mt-1 flex flex-wrap justify-center gap-2 text-sm">{res.unlocked.map((u) => <li key={u.cat + u.id} className="rounded-full bg-surface px-3 py-1">{u.emoji} {u.name}</li>)}</ul></> : <p className="mt-1 text-sm">がんばりがみとめられました！</p>}
            </div>
          )}
        </Card>
      )}
      {n >= 6 && <Card title="今回の給料"><p className="text-center text-2xl font-extrabold text-primary">🎫 ガチャチケット {res.tickets.total} 枚</p><p className="mt-1 text-center text-xs text-muted">基本給 {res.tickets.base} ＋ 満足度ボーナス {res.tickets.bonus}／いまのチケット {res.balance.toLocaleString("ja-JP")} 枚</p></Card>}
      {n >= 7 && <div className="flex flex-col gap-2"><Button type="button" onClick={onHome}>Risyu+ ホームへ戻る</Button><button type="button" onClick={onAgain} className="min-h-12 rounded-full border border-border text-sm font-bold">バリスタEverydayのトップへ</button></div>}
    </div>
  );
}
