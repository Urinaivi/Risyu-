"use client";
import { useEffect } from "react";

/** ダブルタップ・2本指のピンチで、画面が拡大しないようにする（アプリとして使うため）。iPhone は、設定だけでは止まらないので、動きも止める */
export function NoZoom() {
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const multi = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    let last = 0;
    const dbl = (e: TouchEvent) => { const now = Date.now(); if (now - last < 320 && e.touches.length === 0) e.preventDefault(); last = now; };
    document.addEventListener("gesturestart", stop);
    document.addEventListener("gesturechange", stop);
    document.addEventListener("touchmove", multi, { passive: false });
    document.addEventListener("touchend", dbl, { passive: false });
    return () => { document.removeEventListener("gesturestart", stop); document.removeEventListener("gesturechange", stop); document.removeEventListener("touchmove", multi); document.removeEventListener("touchend", dbl); };
  }, []);
  return null;
}
