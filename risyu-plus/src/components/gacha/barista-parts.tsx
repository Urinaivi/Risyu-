"use client";
import { useEffect, useRef, useState } from "react";
import { SWEET_SPOT, artPath, artScore, gaugePrecision, type Pt } from "@/lib/gacha/barista";
import { playSfx } from "@/lib/sfx";
import { MillArt, PotArt } from "./barista-art";

/** ドラッグして、はなしたところで決まるゲージ。緑のところが「ちょうどいい」 */
export function Gauge({ label, left, right, onCommit, touched }: { label: string; left: string; right: string; onCommit: (pos: number) => void; touched: boolean }) {
  const [pos, setPos] = useState(50);
  const [drag, setDrag] = useState(false);
  const [last, setLast] = useState<number | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const at = (e: React.PointerEvent) => { const r = el.current!.getBoundingClientRect(); return Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))); };
  const { center, half } = SWEET_SPOT;
  return (
    <div className="select-none">
      <p className="mb-1 text-xs font-extrabold">{label}</p>
      <div ref={el} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pos} tabIndex={0}
        className="relative h-12 touch-none rounded-2xl border-2 border-[#e8c9bb] bg-white/90"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); setPos(at(e)); }}
        onPointerMove={(e) => { if (drag) setPos(at(e)); }}
        onPointerUp={(e) => { if (!drag) return; setDrag(false); const p = at(e); setPos(p); setLast(p); const pr = gaugePrecision(p); playSfx(pr >= 100 ? "perfect" : pr >= 60 ? "pop" : "miss"); onCommit(p); }}
        onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { const p = Math.min(100, Math.max(0, pos + (e.key === "ArrowLeft" ? -2 : 2))); setPos(p); setLast(p); onCommit(p); } }}>
        <div className="absolute inset-y-0 rounded-xl bg-[#bfe6c4]" style={{ left: `${center - half}%`, width: `${half * 2}%` }} />
        <div className="absolute inset-y-1 w-2 -translate-x-1/2 rounded-full bg-primary shadow" style={{ left: `${pos}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted"><span>{left}</span><span>緑がちょうどいい</span><span>{right}</span></div>
      <p className="mt-1 h-5 text-center text-sm font-bold text-primary" aria-live="polite">{last !== null ? (gaugePrecision(last) >= 100 ? "✨ ぴったり！" : gaugePrecision(last) >= 60 ? "いい感じ！" : "ちょっとずれたかも（もう一度できます）") : touched ? "" : "ドラッグして、はなすと決まります"}</p>
    </div>
  );
}

/** 豆をひく：ミルのハンドルを、円をえがくようになぞって回す（ぐるっと5周でひき終わり） */
export function GrindPad({ onChange }: { onChange: (precision: number) => void }) {
  const GOAL = 5;
  const [turns, setTurns] = useState(0);
  const [angle, setAngle] = useState(0);
  const mill = useRef<HTMLDivElement>(null);
  const st = useRef<{ a: number; sum: number } | null>(null);
  const ang = (e: React.PointerEvent) => {
    const r = mill.current!.getBoundingClientRect();    // ハンドルの回転の中心（ミルの上のほう）をまわりの中心にする
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.17;
    const dx = e.clientX - cx, dy = e.clientY - cy;
    return { a: Math.atan2(dy, dx), r: Math.hypot(dx, dy) / r.width };
  };
  return (
    <div className="flex h-full w-full select-none flex-col items-center gap-1">
      <div className="relative flex min-h-0 w-full flex-1 touch-none items-center justify-center rounded-3xl border-2 border-dashed border-[#e8c9bb] bg-white/60"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); st.current = { a: ang(e).a, sum: 0 }; }}
        onPointerMove={(e) => {
          const s = st.current; if (!s) return;
          const { a, r } = ang(e);
          if (r < 0.08) { s.a = a; return; }          // まんなかすぎると、回していない
          let da = a - s.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
          s.a = a; if (Math.abs(da) > 1) return;      // 急にとびすぎた動きは数えない
          const deg = (da * 180) / Math.PI;
          setAngle((v) => v + deg);
          s.sum += Math.abs(deg);
          if (s.sum >= 360) {
            s.sum -= 360;
            setTurns((c) => { const v = Math.min(GOAL, c + 1); if (v !== c) { playSfx("step"); onChange(Math.round((v / GOAL) * 100)); } return v; });
          }
        }}
        onPointerUp={() => { st.current = null; }} onPointerCancel={() => { st.current = null; }}>
        <MillArt rootRef={mill} angle={angle} className="h-[92%] max-w-[92%]" />
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-accent-soft"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(turns / GOAL) * 100}%` }} /></div>
      <p className="text-center text-[11px] font-bold">{turns >= GOAL ? "ひけました！" : `円をかくように、ぐるぐる！（${turns}/${GOAL}）`}</p>
    </div>
  );
}

/** お湯／ミルクを注ぐ：おしている間だけ出る。ポットは、ゆびで左右に動かせる。はなすと止まる。入れた量が、そのまま「量」になる（緑の線がちょうどいい） */
export function PourPad({ kind, onCommit, touched, children }: { kind: "hot" | "milk"; onCommit: (amount: number) => void; touched: boolean; children: (amount: number, onTarget: boolean) => React.ReactNode }) {
  const [amount, setAmount] = useState(0);
  const [x, setX] = useState(62);            // ポットの位置（% ・ステージの左はしから）
  const [down, setDown] = useState(false);
  const [last, setLast] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ amount: 0, down: false, x: 62 });
  const RATE = kind === "hot" ? 22 : 26;     // 1秒に増える量
  const spoutX = x - 13;                      // ポットの口の位置
  const onTarget = Math.abs(spoutX - 50) < 15;
  useEffect(() => {
    let raf = 0, prev = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - prev) / 1000); prev = t;
      const l = live.current;
      if (l.down && Math.abs(l.x - 13 - 50) < 15 && l.amount < 100) { l.amount = Math.min(100, l.amount + RATE * dt); setAmount(l.amount); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [RATE]);
  const place = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); const v = Math.min(88, Math.max(18, ((e.clientX - r.left) / r.width) * 100)); live.current.x = v; setX(v); };
  const end = () => {
    if (!live.current.down) return;
    live.current.down = false; setDown(false);
    const a = Math.round(live.current.amount); setLast(a);
    if (a > 0) { const pr = gaugePrecision(a); playSfx(pr >= 100 ? "perfect" : pr >= 60 ? "pop" : "miss"); onCommit(a); }
  };
  const col = kind === "hot" ? "rgba(214,232,240,.9)" : "rgba(255,250,240,.96)";
  return (
    <div className="flex h-full w-full select-none flex-col items-center gap-1">
      <div ref={box} role="button" aria-label={kind === "hot" ? "お湯をそそぐ（おしている間だけ出ます）" : "ミルクをそそぐ（おしている間だけ出ます）"} tabIndex={0}
        className="relative min-h-0 w-full flex-1 touch-none overflow-hidden rounded-3xl border-2 border-dashed border-[#e8c9bb] bg-white/50"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); live.current.down = true; setDown(true); place(e); }}
        onPointerMove={(e) => { if (live.current.down) place(e); }}
        onPointerUp={end} onPointerCancel={end}>
        {/* カップ（中央） */}
        <div className="absolute bottom-[3%] left-1/2 h-[58%] -translate-x-1/2">{children(amount, onTarget)}</div>
        {/* ちょうどいい量の目印（緑） */}
        <div className="pointer-events-none absolute bottom-[3%] left-[8%] h-[58%] w-[7%]"><div className="absolute inset-x-0 bottom-0 w-full rounded bg-primary/40" style={{ height: `${amount}%` }} /><div className="absolute inset-x-0 rounded bg-[#7ccf88]/70" style={{ bottom: `${SWEET_SPOT.center - SWEET_SPOT.half}%`, height: `${SWEET_SPOT.half * 2}%` }} /></div>
        {/* ポットと注ぎ口からの水 */}
        <div className="pointer-events-none absolute top-[3%] w-[34%] -translate-x-1/2" style={{ left: `${x}%` }}><PotArt kind={kind} pouring={down} /></div>
        {down && <div className="pointer-events-none absolute w-[6px] -translate-x-1/2 animate-pulse rounded-full" style={{ left: `${spoutX}%`, top: "22%", height: onTarget ? "34%" : "70%", background: col, boxShadow: "0 0 0 1px rgba(107,66,52,.25)" }} />}
      </div>
      <div className="flex w-full items-center justify-between gap-2">
        <p className="text-[11px] font-bold" aria-live="polite">{last === null ? (touched ? "" : "おしている間だけ出るよ。ゆびで左右にも動かせる") : gaugePrecision(last) >= 100 ? "✨ ぴったり！" : gaugePrecision(last) >= 60 ? "いい感じ！" : "ちょっとずれたかも"}</p>
        {amount > 0 && <button type="button" className="min-h-9 shrink-0 rounded-full border-2 border-[#e8c9bb] bg-white px-3 text-[11px] font-bold" onClick={() => { live.current.amount = 0; setAmount(0); setLast(null); }}>やりなおす</button>}
      </div>
    </div>
  );
}

/** ラテアート：お手本の点線を、指でなぞる */
export function ArtPad({ kind, onResult }: { kind: string; onResult: (score: number) => void }) {
  const ref = artPath(kind);
  const box = useRef<SVGSVGElement>(null);
  const [pts, setPts] = useState<Pt[]>([]);
  const [score, setScore] = useState<number | null>(null);
  const [tries, setTries] = useState(0);
  const drawing = useRef(false);
  const pt = (e: React.PointerEvent): Pt => { const r = box.current!.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const MAX = 2;
  return (
    <div className="select-none">
      <p className="mb-1 text-xs font-extrabold">点線をなぞって、模様をえがこう（{Math.min(tries + 1, MAX)} / {MAX} 回目）</p>
      <svg ref={box} viewBox="0 0 1 1" className="mx-auto aspect-square max-h-[42dvh] max-w-full touch-none rounded-full border-4 border-[#c8a27a] bg-[#7b4a2b]"
        onPointerDown={(e) => { if (score !== null) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; setPts([pt(e)]); }}
        onPointerMove={(e) => { if (drawing.current) setPts((p) => [...p, pt(e)]); }}
        onPointerUp={() => { if (!drawing.current) return; drawing.current = false; const s = artScore(pts, kind); setScore(s); setTries((t) => t + 1); playSfx(s >= 80 ? "perfect" : s >= 50 ? "pop" : "miss"); onResult(s); }}>
        <polyline points={ref.map((p) => p.join(",")).join(" ")} fill="none" stroke="#f3dcc0" strokeOpacity={0.55} strokeWidth={0.02} strokeDasharray="0.02 0.03" strokeLinecap="round" />
        {pts.length > 1 && <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#fffaf0" strokeWidth={0.03} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <div className="mt-2 flex items-center justify-center gap-3">
        <p className="text-sm font-bold text-primary" aria-live="polite">{score === null ? "ゆっくりなぞってね" : `できばえ ${score} 点`}</p>
        {score !== null && tries < MAX && <button type="button" className="min-h-11 rounded-full border-2 border-[#e8c9bb] bg-white px-4 text-sm font-bold" onClick={() => { setPts([]); setScore(null); }}>やりなおす</button>}
      </div>
    </div>
  );
}
