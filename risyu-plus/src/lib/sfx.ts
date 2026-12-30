"use client";
/** 効果音：音声ファイルを使わず、ブラウザで合成（Web Audio）。オン/オフは Cookie に保存（端末ごと） */
export type Sfx = "tap" | "ok" | "coin" | "draw" | "rare" | "ssr" | "secret" | "error"
  | "pop" | "chime" | "sparkle" | "heart" | "fanfare" | "whoosh" | "cancel" | "wood"
  | "angry" | "sulk" | "nico" | "count" | "go" | "miss" | "levelup" | "gift"
  | "ticket" | "combo" | "bomb" | "perfect" | "record" | "tick" | "step";
/** ボタンを押したときの音の種類（マイページで選べる） */
export type TapStyle = "pon" | "pico" | "kira" | "koto" | "off";
export const TAP_STYLES: { key: TapStyle; label: string; sfx: Sfx | null }[] = [
  { key: "pon", label: "ぽん", sfx: "tap" }, { key: "pico", label: "ぴこ", sfx: "pop" },
  { key: "kira", label: "きらっ", sfx: "sparkle" }, { key: "koto", label: "コトッ", sfx: "wood" }, { key: "off", label: "ボタン音なし", sfx: null },
];
export const SFX_LIST: { key: Sfx; label: string }[] = [
  { key: "ok", label: "保存できた" }, { key: "coin", label: "コイン・ポイント" }, { key: "heart", label: "ハート" }, { key: "chime", label: "チャイム" },
  { key: "sparkle", label: "きらきら" }, { key: "pop", label: "ぴこ" }, { key: "whoosh", label: "しゅっ（送信）" }, { key: "cancel", label: "取り消し・削除" },
  { key: "error", label: "エラー" }, { key: "draw", label: "ガチャ" }, { key: "rare", label: "SR" }, { key: "ssr", label: "SSR" }, { key: "secret", label: "SECRET" }, { key: "fanfare", label: "ファンファーレ" },
  { key: "nico", label: "なでた（にこっ）" }, { key: "angry", label: "おこった" }, { key: "sulk", label: "すねた" }, { key: "gift", label: "プレゼント" },
  { key: "ticket", label: "チケットゲット" }, { key: "combo", label: "コンボ" }, { key: "bomb", label: "ばくだん" }, { key: "perfect", label: "ぴったり" }, { key: "record", label: "ハイスコア" }, { key: "tick", label: "チクタク" }, { key: "step", label: "ステップ" },
  { key: "count", label: "カウント" }, { key: "go", label: "スタート" }, { key: "miss", label: "ミス" }, { key: "levelup", label: "レベルアップ" },
];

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
  pop: [[1175, 0, 0.04, 0.07], [1568, 0.04, 0.07, 0.07]],
  chime: [[1047, 0, 0.4, 0.1], [1319, 0.12, 0.45, 0.08], [1568, 0.24, 0.55, 0.07]],
  sparkle: [[2093, 0, 0.08, 0.05], [2637, 0.05, 0.08, 0.05], [3136, 0.1, 0.12, 0.04], [2349, 0.16, 0.14, 0.04]],
  heart: [[587, 0, 0.12, 0.1], [698, 0.1, 0.12, 0.1], [880, 0.2, 0.3, 0.1]],
  fanfare: [[523, 0, 0.1, 0.1, "triangle"], [523, 0.12, 0.1, 0.1, "triangle"], [523, 0.24, 0.1, 0.1, "triangle"], [659, 0.36, 0.3, 0.12, "triangle"], [784, 0.62, 0.5, 0.13, "triangle"]],
  whoosh: [[400, 0, 0.08, 0.05, "sawtooth"], [600, 0.05, 0.08, 0.05, "sawtooth"], [900, 0.1, 0.12, 0.04, "sawtooth"]],
  cancel: [[523, 0, 0.1, 0.09], [392, 0.1, 0.16, 0.09]],
  wood: [[330, 0, 0.05, 0.12, "triangle"], [262, 0.03, 0.06, 0.08, "triangle"]],
  angry: [[196, 0, 0.12, 0.12, "sawtooth"], [185, 0.1, 0.12, 0.12, "sawtooth"], [147, 0.2, 0.3, 0.13, "sawtooth"]],
  sulk: [[440, 0, 0.18, 0.08, "triangle"], [370, 0.18, 0.2, 0.08, "triangle"], [311, 0.4, 0.45, 0.07, "triangle"]],
  nico: [[784, 0, 0.07, 0.07], [1047, 0.06, 0.1, 0.07], [1319, 0.12, 0.16, 0.06]],
  count: [[880, 0, 0.12, 0.09, "square"]],
  go: [[880, 0, 0.1, 0.09, "square"], [1319, 0.1, 0.3, 0.1, "square"]],
  miss: [[330, 0, 0.1, 0.09, "square"], [247, 0.09, 0.18, 0.09, "square"]],
  levelup: [[659, 0, 0.08, 0.09, "triangle"], [784, 0.08, 0.08, 0.09, "triangle"], [988, 0.16, 0.08, 0.09, "triangle"], [1319, 0.24, 0.3, 0.1, "triangle"]],
  ticket: [[988, 0, 0.08, 0.1, "triangle"], [1319, 0.08, 0.08, 0.1, "triangle"], [1568, 0.16, 0.1, 0.11, "triangle"], [1976, 0.26, 0.45, 0.12, "triangle"], [2637, 0.34, 0.4, 0.06]],
  combo: [[1175, 0, 0.05, 0.07], [1568, 0.05, 0.05, 0.07], [2093, 0.1, 0.12, 0.07]],
  bomb: [[110, 0, 0.25, 0.2, "sawtooth"], [70, 0.05, 0.3, 0.2, "square"], [55, 0.12, 0.35, 0.14, "sawtooth"]],
  perfect: [[1319, 0, 0.07, 0.09], [1760, 0.06, 0.07, 0.09], [2349, 0.12, 0.25, 0.1], [3136, 0.2, 0.3, 0.06]],
  record: [[523, 0, 0.1, 0.1, "triangle"], [659, 0.1, 0.1, 0.1, "triangle"], [784, 0.2, 0.1, 0.1, "triangle"], [1047, 0.3, 0.1, 0.11, "triangle"], [1319, 0.4, 0.1, 0.11, "triangle"], [1568, 0.5, 0.6, 0.12, "triangle"]],
  tick: [[1500, 0, 0.03, 0.05, "square"]],
  step: [[523, 0, 0.05, 0.07, "triangle"]],
  gift: [[784, 0, 0.1, 0.1, "triangle"], [988, 0.1, 0.1, 0.1, "triangle"], [1175, 0.2, 0.1, 0.1, "triangle"], [1568, 0.3, 0.5, 0.11, "triangle"], [2093, 0.42, 0.4, 0.06]],
};

export function playSfx(kind: Sfx): void {
  if (!sfxEnabled()) return;
  const a = audio();
  if (!a) return;
  for (const [f, at, d, v, t] of SEQ[kind]) note(a, f, at, d, v ?? 0.12, t ?? "sine");
}

export function tapStyle(): TapStyle {
  if (typeof document === "undefined") return "pon";
  const v = document.cookie.match(/(?:^|; )risyu_tap=([a-z]+)/)?.[1];
  return TAP_STYLES.some((t) => t.key === v) ? (v as TapStyle) : "pon";
}
export function setTapStyle(s: TapStyle): void {
  document.cookie = `risyu_tap=${s}; path=/; max-age=31536000; samesite=lax`;
}
export function playTap(): void {
  const k = TAP_STYLES.find((t) => t.key === tapStyle())?.sfx;
  if (k) playSfx(k);
}

/** 通信が成功したときの音。画面ごとに、ふさわしい音にする（ガチャの抽選とクエストの受け取りは、画面の側で鳴らす） */
export function sfxForApi(method: string, path: string): Sfx | null {
  if (path.startsWith("/api/gacha/draw") || path.startsWith("/api/gacha/quests/claim")) return null;
  if (path.startsWith("/api/auth/") || path.startsWith("/api/gacha/albums") || path.startsWith("/api/gacha/avatar")) return null;
  if (method === "DELETE") return "cancel";
  if (path.startsWith("/api/gacha/events/")) return "gift";
  if (path.startsWith("/api/points/clear") || path.startsWith("/api/points/week-clear")) return "fanfare";
  if (path.startsWith("/api/gacha/sell") || path.startsWith("/api/gacha/exchange") || path.includes("/payments") || path.startsWith("/api/money") || path.startsWith("/api/debts") || path.startsWith("/api/offsets")) return "coin";
  if (path.startsWith("/api/letters")) return "whoosh";
  if (path.startsWith("/api/wishes")) return "heart";
  if (path.startsWith("/api/period-days") || path.startsWith("/api/periods") || path.startsWith("/api/memos")) return "chime";
  return "ok";
}
