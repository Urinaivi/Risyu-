"use client";
import { useEffect, useRef, useState } from "react";
import { SWEET_SPOT, artPath, artScore, gaugePrecision, type Paint, type Pt } from "@/lib/gacha/barista";
import { playSfx } from "@/lib/sfx";
import { MillArt, PotArt } from "./barista-art";
import { PaintSvg } from "./barista-ui";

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

export const MILK_ZONES = [
  { key: "few", label: "すくなめ", from: 0, to: 33, col: "#8fd3f4" },
  { key: "mid", label: "ふつう", from: 33, to: 66, col: "#ffd95a" },
  { key: "many", label: "たっぷり", from: 66, to: 100, col: "#ff9ec0" },
] as const;
export const milkZone = (amount: number) => MILK_ZONES.find((z) => amount <= z.to) ?? MILK_ZONES[2];
const HOT_BAND = 15;          // 緑のはば（50±15）
const HOT_UP = 24, HOT_DOWN = 12, HOT_WATER = 20;   // 1秒あたり：ゲージが右へ／待つと左へ／お湯の量（全部で100）

/** お湯／ミルクを注ぐ：おしている間だけ出る。ポットは、ゆびで左右に動かせる。はなすと止まる。
 *  お湯：量は固定（100）。少しずつ注いで、ゲージを緑の中に保つ。待つとゲージは左へもどる。全部入れたら終わり。
 *  ミルク：入れた量を、水色（すくなめ）・黄色（ふつう）・ピンク（たっぷり）のメーターで見ながら決める */
export function PourPad({ kind, onCommit, touched, children }: { kind: "hot" | "milk"; onCommit: (amount: number, pour?: number) => void; touched: boolean; children: (amount: number, onTarget: boolean) => React.ReactNode }) {
  const [amount, setAmount] = useState(0);
  const [marker, setMarker] = useState(50);
  const [x, setX] = useState(62);            // ポットの位置（% ・ステージの左はしから）
  const [down, setDown] = useState(false);
  const [last, setLast] = useState<number | null>(null);      // milk：はなした量／hot：出来（0〜100）
  const [fin, setFin] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ amount: 0, down: false, x: 62, marker: 50, started: false, el: 0, inb: 0, sum: 0, done: false });
  const commit = useRef(onCommit); useEffect(() => { commit.current = onCommit; });
  const RATE = kind === "hot" ? HOT_WATER : 26;     // 1秒に増える量
  const spoutX = x - 13;                      // ポットの口の位置
  const onTarget = Math.abs(spoutX - 50) < 15;
  useEffect(() => {
    let raf = 0, prev = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - prev) / 1000); prev = t;
      const l = live.current;
      const pouring = l.down && Math.abs(l.x - 13 - 50) < 15 && l.amount < 100 && !l.done;
      if (kind === "milk") {
        if (pouring) { l.amount = Math.min(100, l.amount + RATE * dt); setAmount(l.amount); }
      } else if (!l.done) {
        if (pouring) { l.started = true; l.amount = Math.min(100, l.amount + RATE * dt); l.marker = Math.min(100, l.marker + HOT_UP * dt); }
        else if (l.started) l.marker = Math.max(0, l.marker - HOT_DOWN * dt);
        if (l.started) { l.el += dt; l.sum += l.marker * dt; if (Math.abs(l.marker - 50) <= HOT_BAND) l.inb += dt; }
        setAmount(l.amount); setMarker(l.marker);
        if (l.amount >= 100) {
          l.done = true; l.down = false; setDown(false); setFin(true);
          const pour = Math.round((l.inb / Math.max(0.001, l.el)) * 100), pos = Math.round(l.sum / Math.max(0.001, l.el));
          setLast(pour); playSfx(pour >= 85 ? "perfect" : pour >= 50 ? "pop" : "miss"); commit.current(pos, pour);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [RATE, kind]);
  const place = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); const v = Math.min(88, Math.max(18, ((e.clientX - r.left) / r.width) * 100)); live.current.x = v; setX(v); };
  const end = () => {
    if (!live.current.down) return;
    live.current.down = false; setDown(false);
    if (kind === "milk") { const a = Math.round(live.current.amount); setLast(a); if (a > 0) { playSfx("pop"); onCommit(a); } }
  };
  const reset = () => { Object.assign(live.current, { amount: 0, marker: 50, started: false, el: 0, inb: 0, sum: 0, done: false }); setAmount(0); setMarker(50); setLast(null); setFin(false); };
  const col = kind === "hot" ? "rgba(214,232,240,.9)" : "rgba(255,250,240,.96)";
  const zone = milkZone(amount);
  const inBand = Math.abs(marker - 50) <= HOT_BAND;
  return (
    <div className="flex h-full w-full select-none flex-col items-center gap-1">
      <div ref={box} role="button" aria-label={kind === "hot" ? "お湯をそそぐ（おしている間だけ出ます）" : "ミルクをそそぐ（おしている間だけ出ます）"} tabIndex={0}
        className="relative min-h-0 w-full flex-1 touch-none overflow-hidden rounded-3xl border-2 border-dashed border-[#e8c9bb] bg-white/50"
        onPointerDown={(e) => { if (live.current.done) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); live.current.down = true; setDown(true); place(e); }}
        onPointerMove={(e) => { if (live.current.down) place(e); }}
        onPointerUp={end} onPointerCancel={end}>
        {/* カップ（中央） */}
        <div className="absolute bottom-[3%] left-1/2 h-[58%] -translate-x-1/2">{children(amount, onTarget)}</div>
        {kind === "milk" ? (
          /* ミルクの量メーター：水色＝すくなめ／黄色＝ふつう／ピンク＝たっぷり（入った分だけ、こい色） */
          <div className="pointer-events-none absolute bottom-[3%] left-[6%] flex h-[58%] items-stretch gap-1">
            <div className="relative w-[1.1rem] overflow-hidden rounded-md border-2 border-[#e8c9bb] bg-white">
              {MILK_ZONES.map((z) => <div key={z.key} className="absolute inset-x-0" style={{ bottom: `${z.from}%`, height: `${z.to - z.from}%`, background: z.col, opacity: amount > z.from ? 1 : 0.3 }}>
                {amount > z.from && amount < z.to && <div className="absolute inset-x-0 top-0 bg-white/70" style={{ height: `${100 - ((amount - z.from) / (z.to - z.from)) * 100}%` }} />}
              </div>)}
            </div>
            <div className="flex flex-col-reverse justify-between py-1 text-[9px] font-extrabold leading-none">{MILK_ZONES.map((z) => <span key={z.key} style={{ opacity: zone.key === z.key && amount > 0 ? 1 : 0.55 }}>{z.label}</span>)}</div>
          </div>
        ) : (
          <div className="pointer-events-none absolute bottom-[3%] left-[8%] h-[58%] w-[7%] overflow-hidden rounded border-2 border-[#e8c9bb] bg-white"><div className="absolute inset-x-0 bottom-0 bg-[#9fd2ee]" style={{ height: `${amount}%` }} /></div>
        )}
        {/* ポットと注ぎ口からの水 */}
        <div className="pointer-events-none absolute top-[3%] w-[34%] -translate-x-1/2" style={{ left: `${x}%` }}><PotArt kind={kind} pouring={down} /></div>
        {down && <div className="pointer-events-none absolute w-[6px] -translate-x-1/2 animate-pulse rounded-full" style={{ left: `${spoutX}%`, top: "22%", height: onTarget ? "34%" : "70%", background: col, boxShadow: "0 0 0 1px rgba(107,66,52,.25)" }} />}
      </div>
      {kind === "hot" && (
        <div className="w-full">
          <div role="meter" aria-label="抽出のゲージ" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(marker)} className="relative h-5 w-full rounded-full border-2 border-[#e8c9bb] bg-white/90">
            <div className="absolute inset-y-0 rounded-full bg-[#bfe6c4]" style={{ left: `${50 - HOT_BAND}%`, width: `${HOT_BAND * 2}%` }} />
            <div className="absolute -inset-y-0.5 w-2.5 -translate-x-1/2 rounded-full border border-white shadow transition-colors" style={{ left: `${marker}%`, background: inBand ? "#2f9e44" : "#e0457b" }} />
          </div>
          <div className="mt-0.5 flex justify-between text-[10px] text-muted"><span>うすい</span><span>緑の中に入れよう</span><span>こい</span></div>
        </div>
      )}
      <div className="flex w-full items-center justify-between gap-2">
        <p className="text-[11px] font-bold" aria-live="polite">
          {kind === "hot"
            ? (fin ? (last! >= 85 ? "✨ じょうず！ぜんぶ入ったよ" : last! >= 50 ? "いい感じ！ぜんぶ入ったよ" : "ぜんぶ入ったよ（ゲージがずれたかも）") : touched && amount === 0 ? "" : amount === 0 ? "おしている間だけ出るよ。少しずつ入れてね" : "ゲージを緑に。待つと左へもどるよ")
            : (amount > 0 ? `いま：${zone.label}` : touched ? "" : "おしている間だけ出るよ。色で量がわかるよ")}
        </p>
        {amount > 0 && <button type="button" className="min-h-9 shrink-0 rounded-full border-2 border-[#e8c9bb] bg-white px-3 text-[11px] font-bold" onClick={reset}>やりなおす</button>}
      </div>
    </div>
  );
}

/** トッピングのお絵描き：チョコソース＝ペン／シナモン＝スプレー（粉がぱらぱら）／マシュマロ＝タップで置く */
const MAX_MALLOW = 8, MAX_DOTS = 1400;
export function ToppingPad({ kind, paint, onPaint, surface }: { kind: "choco" | "cinnamon" | "marshmallow"; paint: Paint; onPaint: (p: Paint) => void; surface: string }) {
  const box = useRef<SVGSVGElement>(null);
  const down = useRef(false);
  const cur = useRef<Pt | null>(null);
  const paintRef = useRef(paint); useEffect(() => { paintRef.current = paint; });
  const pt = (e: { clientX: number; clientY: number }): Pt => { const r = box.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  const inside = (q: Pt) => Math.hypot(q[0] - 0.5, q[1] - 0.5) <= 0.5;
  const paintFn = useRef(onPaint); useEffect(() => { paintFn.current = onPaint; });
  useEffect(() => {
    if (kind !== "cinnamon") return;
    const t = setInterval(() => {
      const c = cur.current; if (!c || !down.current) return;
      const add: Pt[] = [];
      for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.06; add.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]); }
      const p = paintRef.current;
      paintFn.current({ ...p, cin: [...p.cin, ...add].slice(-MAX_DOTS) });
    }, 55);
    return () => clearInterval(t);
  }, [kind]);
  const none = kind === "choco" ? paint.choco.length === 0 : kind === "cinnamon" ? paint.cin.length === 0 : paint.mallow.length === 0;
  return (
    <div className="flex h-full w-full select-none flex-col items-center gap-1">
      <p className="w-full shrink-0 text-center text-[11px] font-extrabold">{kind === "choco" ? "ゆびで、ソースをお絵描き！" : kind === "cinnamon" ? "なぞると、粉がぱらぱらかかるよ" : "タップして、マシュマロをのせよう"}</p>
      <div className="relative aspect-square min-h-0 max-w-full flex-1 rounded-full border-4 border-[#c8a27a]" style={{ background: surface }}>
        <div className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle at 35% 30%, rgba(255,255,255,.22), transparent 55%)" }} />
        <PaintSvg paint={paint} topping={kind} className="pointer-events-none absolute inset-0 h-full w-full" />
        <svg ref={box} viewBox="0 0 1 1" className="absolute inset-0 h-full w-full touch-none" aria-label="トッピングをえがく場所"
          onPointerDown={(e) => {
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
            const q = pt(e); if (!inside(q)) return;
            down.current = true; cur.current = q;
            const p = paintRef.current;
            if (kind === "choco") { onPaint({ ...p, choco: [...p.choco, [q]] }); playSfx("tap"); }
            else if (kind === "marshmallow") { down.current = false; if (p.mallow.length < MAX_MALLOW) { onPaint({ ...p, mallow: [...p.mallow, q] }); playSfx("pop"); } }
          }}
          onPointerMove={(e) => {
            if (!down.current) return;
            const q = pt(e); cur.current = q;
            if (kind === "choco" && inside(q)) { const p = paintRef.current; const st = p.choco[p.choco.length - 1]; if (!st) return; onPaint({ ...p, choco: [...p.choco.slice(0, -1), [...st, q]] }); }
          }}
          onPointerUp={() => { down.current = false; cur.current = null; }} onPointerCancel={() => { down.current = false; cur.current = null; }} />
      </div>
      <div className="flex shrink-0 items-center justify-center gap-3">
        <p className="text-[11px] font-bold">{none ? "しなくてもOK（そのままでもいいよ）" : "いい感じ！"}</p>
        {!none && <button type="button" className="min-h-9 rounded-full border-2 border-[#e8c9bb] bg-white px-3 text-[11px] font-bold" onClick={() => onPaint(kind === "choco" ? { ...paint, choco: [] } : kind === "cinnamon" ? { ...paint, cin: [] } : { ...paint, mallow: [] })}>けす</button>}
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
