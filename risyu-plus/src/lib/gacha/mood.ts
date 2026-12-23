"use client";
import type { ExprKey } from "./avatar";

/** うれしいことがあった直後に、画面を移ってもアバターがその気持ちの表情をするための、ごく短い覚え書き（メモリ上だけ） */
let last: { kind: ExprKey; at: number } | null = null;
export function setMood(kind: ExprKey): void { last = { kind, at: Date.now() }; }
export function takeMood(withinMs = 12000): ExprKey | null {
  if (!last || Date.now() - last.at > withinMs) return null;
  const k = last.kind; last = null; return k;
}
