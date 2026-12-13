"use client";
import { useEffect, useRef, useState } from "react";

// 画面の一番上で、下に引っぱって離すと、ページを読み込み直す（ホーム画面アプリにはこの動きが無いため）
const THRESHOLD = 80;
const MAX = 120;

export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [loading, setLoading] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
    const blocked = (t: EventTarget | null) =>
      !!document.querySelector("dialog[open]") ||
      (t instanceof Element && !!t.closest("input, textarea, select, [data-no-pull]"));

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !atTop() || blocked(e.target)) { start.current = null; return; }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onMove = (e: TouchEvent) => {
      const s = start.current;
      if (!s) return;
      const dy = e.touches[0].clientY - s.y;
      const dx = Math.abs(e.touches[0].clientX - s.x);
      if (dy <= 0 || dx > dy || !atTop()) { pullRef.current = 0; setPull(0); return; }
      const v = Math.min(MAX, dy * 0.5);
      pullRef.current = v;
      setPull(v);
    };
    const onEnd = () => {
      const fired = pullRef.current >= THRESHOLD / 2; // 指で約80px引っぱると、表示は40px
      start.current = null;
      pullRef.current = 0;
      if (fired) { setLoading(true); setPull(40); window.location.reload(); } else setPull(0);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  if (pull === 0 && !loading) return null;
  const ready = pull >= THRESHOLD / 2;
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center" style={{ transform: `translateY(${Math.max(0, pull - 28)}px)` }}>
      <span className="mt-2 rounded-full bg-surface px-4 py-1.5 text-xs font-bold text-primary shadow-md">
        {loading ? "更新中…" : ready ? "はなして更新 ↻" : "↓ 引っぱって更新"}
      </span>
    </div>
  );
}
