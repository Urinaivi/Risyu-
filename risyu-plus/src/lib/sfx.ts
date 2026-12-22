"use client";
/** 効果音：音声ファイルを使わず、ブラウザで合成（Web Audio）。オン/オフは Cookie に保存（端末ごと） */
export type Sfx = "tap" | "ok" | "coin" | "draw" | "rare" | "ssr" | "secret" | "error";

const COOKIE = "risyu_sfx";
let ctx: AudioContext | null = null;

export function sfxEnabled(): boolean {
  if (typeof document === "undefined") return false;
  return !/(?:^|; )risyu_sfx=off/.test(document.cookie);
}
export function setSfxEnabled(on: boolean): void {
  document.cookie = `${COOKIE}=${on ? "on" : "off"}; path=/; max-age=31536000; samesite=lax`;
}

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}

function note(a: AudioContext, freq: number, at: number, dur: number, vol = 0.12, type: OscillatorType = "sine") {
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.value = freq;
  const t = a.currentTime + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

const SEQ: Record<Sfx, [number, number, number, number?, OscillatorType?][]> = {
  tap: [[880, 0, 0.05, 0.05]],
  ok: [[660, 0, 0.09], [880, 0.08, 0.14]],
  coin: [[988, 0, 0.07], [1319, 0.07, 0.2]],
  draw: [[392, 0, 0.1], [523, 0.1, 0.1], [659, 0.2, 0.18]],
  rare: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.25]],
  ssr: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.12], [1047, 0.3, 0.12], [1319, 0.4, 0.4, 0.14, "triangle"]],
  secret: [[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.12], [1047, 0.3, 0.12], [1319, 0.4, 0.15], [1568, 0.5, 0.15], [2093, 0.6, 0.7, 0.16, "triangle"]],
  error: [[220, 0, 0.18, 0.1, "square"], [196, 0.14, 0.22, 0.1, "square"]],
};

export function playSfx(kind: Sfx): void {
  if (!sfxEnabled()) return;
  const a = audio();
  if (!a) return;
  for (const [f, at, d, v, t] of SEQ[kind]) note(a, f, at, d, v ?? 0.12, t ?? "sine");
}
