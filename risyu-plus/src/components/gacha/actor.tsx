"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { playSfx } from "@/lib/sfx";
import { AvatarStack } from "./avatar-stack";
import { CANVAS_H, CANVAS_W, type ExprKey, type Layer } from "@/lib/gacha/avatar";
import { StrokeCounter, canRoam, nextDelayMs, pickAction, pickEffect, type Action, type Screen } from "@/lib/gacha/behavior";

export type Cue = { n: number; action: Action; x?: number };
type Fx = { id: number; ch: string; dx: number };

const EFFECT: Partial<Record<Action, string>> = { coins: "🪙", calendar: "📅", browse: "🎁", relax: "🍵", wave: "👋", sparkle: "✨", sleep: "💤", dance: "🎵", gesture: "💭", twirl: "🌸" };
const HOLD_MS: Partial<Record<Action, number>> = { sit: 6000, sleep: 9000, peek: 5000, dance: 3200, twirl: 1400 };
const jstHour = (): number => (new Date().getUTCHours() + 9) % 24;
const reduced = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** アバター1体の動きをまとめて管理する。
 *  - アプリが開いていて、見えているあいだだけ動く（隠れたらタイマーを止める。戻っても溜まった分をまとめては動かない）
 *  - 次の行動までは 30秒〜3分のランダム。睡眠は夜（日本時間 22時〜7時）だけ
 *  - 横に動けるのは、動きの段階が高いときだけ（roam=true）。動いても、画面の外には出ない（0〜1 の範囲に収める） */
export function useActor(o: { tier: number; screen: Screen; startX: number; startFace?: 1 | -1; roam: boolean; cue?: Cue; onStrokes?: (n: number) => void; sad?: boolean; bound?: () => [number, number] }) {
  const { tier, screen, roam, cue, onStrokes, sad } = o;
  const boundRef = useRef(o.bound);
  useEffect(() => { boundRef.current = o.bound; });
  const [action, setAction] = useState<Action | null>(null);
  const [x, setX] = useState(o.startX);
  const [face, setFace] = useState<1 | -1>(o.startFace ?? -1);   // 1=右向き（絵は左向きなので反転して表示）／-1=左向き
  const [walkMs, setWalkMs] = useState(0);
  const [fx, setFx] = useState<Fx[]>([]);
  const xRef = useRef(o.startX);
  const timers = useRef<{ next?: ReturnType<typeof setTimeout>; end?: ReturnType<typeof setTimeout> }>({});
  const idRef = useRef(0);
  const counter = useRef(new StrokeCounter());
  const pending = useRef(0);
  const flushT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragging = useRef(false);
  // 表情：なでられる→にこっ／手を振る・踊る→楽しい／何回もつつく→おこる→すねる。連続ログインが途切れている間は、かなしい
  const [flash, setFlash] = useState<ExprKey | null>(null);
  const flashT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pokes = useRef<number[]>([]);
  const lastNico = useRef(0);
  const grumpyUntil = useRef(0);   // つつきすぎておこったあとは、しばらく笑わない（すねたまま）
  const show = useCallback((k: ExprKey, ms: number, then?: () => void) => {
    if ((k === "nico" || k === "fun") && Date.now() < grumpyUntil.current) return;
    clearTimeout(flashT.current); setFlash(k);
    flashT.current = setTimeout(() => { setFlash(null); then?.(); }, ms);
  }, []);
  useEffect(() => () => clearTimeout(flashT.current), []);
  const expr: ExprKey | null = flash ?? (sad ? "sad" : null);

  const spawn = useCallback((ch: string) => {
    const id = ++idRef.current;
    setFx((l) => [...l.slice(-5), { id, ch, dx: Math.round((Math.random() - 0.5) * 36) }]);
    setTimeout(() => setFx((l) => l.filter((f) => f.id !== id)), 1400);
  }, []);

  const perform = useCallback((a: Action, target?: number) => {
    clearTimeout(timers.current.end);
    if (a === "walk") {
      if (!roam || reduced()) return;
      let to = Math.min(1, Math.max(0, target ?? Math.random()));
      if (boundRef.current) { const [lo, hi] = boundRef.current(); to = Math.min(hi, Math.max(lo, to)); }   // 相手に近づきすぎない範囲に収める
      const dist = Math.abs(to - xRef.current);
      const ms = Math.round(dist * 9000) + 300;   // ゆっくり歩く
      setFace(to >= xRef.current ? 1 : -1);
      setWalkMs(ms); setAction("walk"); setX(to); xRef.current = to;
      timers.current.end = setTimeout(() => { setAction(null); setWalkMs(0); }, ms + 100);
      return;
    }
    setWalkMs(0); setAction(a);
    const e = EFFECT[a]; if (e) spawn(e);
    if (a === "look" || a === "gesture" || a === "relax") show("nico", HOLD_MS[a] ?? 2800);
    if (a === "wave" || a === "dance" || a === "twirl" || a === "sparkle" || a === "coins" || a === "browse") show("fun", HOLD_MS[a] ?? 2800);
    timers.current.end = setTimeout(() => setAction(null), HOLD_MS[a] ?? 2800);
  }, [roam, spawn, show]);

  // 自分で動く（段階が0なら何もしない）
  useEffect(() => {
    if (tier <= 0) return;
    const t = timers.current;
    const schedule = () => {
      clearTimeout(t.next);
      t.next = setTimeout(() => {
        const a = pickAction(tier, screen, jstHour(), Math.random);
        if (a && !document.hidden) perform(a);
        schedule();
      }, nextDelayMs(Math.random));
    };
    const onVis = () => { if (document.hidden) { clearTimeout(t.next); clearTimeout(t.end); setAction(null); setWalkMs(0); } else schedule(); };
    if (!document.hidden) schedule();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); clearTimeout(t.next); clearTimeout(t.end); };
  }, [tier, screen, perform]);

  // ホームで二人いっしょに動く合図
  const lastCue = useRef(0);
  useEffect(() => {
    if (cue && cue.n !== lastCue.current) { lastCue.current = cue.n; perform(cue.action, cue.x); }
  }, [cue, perform]);

  const flush = useCallback(() => {
    const n = pending.current; pending.current = 0;
    if (n > 0) onStrokes?.(n);
  }, [onStrokes]);
  useEffect(() => () => clearTimeout(flushT.current), []);

  // 撫でる：アバターの上を横になぞる
  const bind = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const now = Date.now();
      pokes.current = [...pokes.current.filter((t) => now - t < 2500), now];
      if (Date.now() < grumpyUntil.current) { /* すねている間は、さわっても笑わない */ }
      else if (pokes.current.length >= 5) { pokes.current = []; grumpyUntil.current = Date.now() + 3000 + 10000; playSfx("angry"); show("angry", 3000, () => { playSfx("sulk"); show("sulk", 10000); }); }
      else show("nico", 1800);   // さわられただけでも、にこっとする
      dragging.current = true; counter.current.reset(); counter.current.move(e.clientX); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 対応していない端末 */ } },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!dragging.current) return;
      if (counter.current.move(e.clientX) > 0) {
        spawn(pickEffect(Math.random));
        pokes.current = [];
        if (Date.now() >= grumpyUntil.current && Date.now() - lastNico.current > 700) { lastNico.current = Date.now(); playSfx("nico"); }
        show("nico", 2500);
        pending.current += 1;
        clearTimeout(flushT.current);
        flushT.current = setTimeout(flush, 1200);
      }
    },
    onPointerUp: () => { dragging.current = false; clearTimeout(flushT.current); flush(); },
    onPointerCancel: () => { dragging.current = false; clearTimeout(flushT.current); flush(); },
  };
  return { action, x, xNow: () => xRef.current, face, setFace, walkMs, fx, bind, perform, expr, show, busy: () => action !== null };
}

/** アバターの体（髪をふくむ）の横はば。左右の端では、絵の余白が舞台の外にはみ出してよい */
export const BODY_W = 84;
/** 管理画面で表情の絵を決めていないときの、気持ちの目印（絵が決まっていれば、そちらを使う） */
const BADGE: Record<ExprKey, string> = { nico: "😊", fun: "🎵", sad: "💧", angry: "💢", sulk: "😤" };

/** キャンバスの下端から、足の裏までのドット数（ベースボディは y=116 で終わる） */
export const FOOT_GAP = CANVAS_H - 116;

export function Actor({ layers, faces, scale, label, actor, tier, shift = 0, turn = 0 }: {
  turn?: number; layers: Layer[]; faces?: Partial<Record<ExprKey, Layer[]>>; scale: number; label: string; actor: ReturnType<typeof useActor>; tier: number; shift?: number;
}) {
  const { action, x, face, walkMs, fx, bind } = actor;
  const W = CANVAS_W * scale, bw = BODY_W * scale;
  const cls = action ? `av-${action}` : tier >= 1 ? "av-idle" : "";
  return (
    <div className="pointer-events-auto absolute bottom-0 touch-pan-y select-none" {...bind}
      style={{
        width: W, height: CANVAS_H * scale, cursor: "pointer",
        left: `calc((100% - ${bw}px) * ${x} - ${(W - bw) / 2}px)`,
        transition: walkMs ? `left ${walkMs}ms linear` : "transform .6s ease",
        transform: shift ? `translateX(${shift}%)` : undefined,
      }}>
      {/* 影は足もとに置く（キャンバスの下には、足から30ドットぶんの余白がある） */}
      <span aria-hidden className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[50%] bg-text/15 blur-[1.5px]" style={{ bottom: FOOT_GAP * scale - 4 * scale, width: 54 * scale, height: 9 * scale }} />
      <div className={`relative ${cls}`} style={{ transform: `${turn ? `perspective(520px) rotateY(${face === 1 ? turn : -turn}deg) ` : ""}${face === 1 ? "scaleX(-1)" : ""}`.trim() || undefined }}>
        <AvatarStack layers={(actor.expr && faces?.[actor.expr]) || layers} scale={scale} label={label} />
      </div>
      {actor.expr && !faces?.[actor.expr] && (
        <span aria-hidden className="gacha-pop pointer-events-none absolute right-[20%] top-[2%] text-2xl drop-shadow">{BADGE[actor.expr]}</span>
      )}
      {fx.map((f) => (
        <span key={f.id} aria-hidden className="av-fx pointer-events-none absolute -top-2 text-xl" style={{ left: `calc(50% + ${f.dx}px)` }}>{f.ch}</span>
      ))}
    </div>
  );
}

export { canRoam };
