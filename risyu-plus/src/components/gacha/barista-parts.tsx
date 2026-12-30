"use client";
import { useRef, useState } from "react";
import { SWEET_SPOT, artPath, artScore, gaugePrecision, type Pt } from "@/lib/gacha/barista";
import { playSfx } from "@/lib/sfx";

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

/** 豆をひく：左右にすばやくスワイプ */
export function GrindPad({ onChange }: { onChange: (precision: number) => void }) {
  const GOAL = 8;
  const [n, setN] = useState(0);
  const st = useRef<{ x: number; dir: 0 | 1 | -1; run: number } | null>(null);
  return (
    <div className="select-none">
      <p className="mb-1 text-xs font-extrabold">豆をひく（左右にスワイプ）</p>
      <div className="relative flex h-20 touch-none items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-[#e8c9bb] bg-white/90 text-3xl"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); st.current = { x: e.clientX, dir: 0, run: 0 }; }}
        onPointerMove={(e) => {
          const s = st.current; if (!s) return;
          const dx = e.clientX - s.x; if (Math.abs(dx) < 36) return;
          const dir = dx > 0 ? 1 : -1; s.x = e.clientX;
          if (s.dir !== dir) { s.dir = dir; setN((c) => { const v = Math.min(GOAL, c + 1); if (v !== c) { playSfx("step"); onChange(Math.round((v / GOAL) * 100)); } return v; }); }
        }}
        onPointerUp={() => { st.current = null; }} onPointerCancel={() => { st.current = null; }}>
        <span aria-hidden style={{ transform: `rotate(${n * 45}deg)`, transition: "transform .2s" }}>⚙️</span>
        <div className="absolute inset-x-3 bottom-2 h-2 overflow-hidden rounded-full bg-accent-soft"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(n / GOAL) * 100}%` }} /></div>
      </div>
      <p className="mt-1 text-center text-xs text-muted">{n >= GOAL ? "ひけました！" : `ごりごり… ${n} / ${GOAL}（ひかなくても進めますが、すこし味がおちます）`}</p>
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
