/* eslint-disable @next/next/no-img-element */
"use client";
import { useEffect, useRef, useState } from "react";
import { sfxEnabled } from "@/lib/sfx";
import type { Rarity } from "@/lib/gacha/engine";

/** ガチャを引いたときの、ギフトボックスの演出。レア度が高いほど、長く・派手になる。
 *  終わったら onDone を呼ぶ（そのあとに、いつものカードが出る）。「スキップ」でいつでも飛ばせる。 */

type Tier = { c: string; dur: number; k: number };
const TIERS: Record<Rarity, Tier> = {
  N: { c: "#ffd6f0", dur: 1.3, k: 0 }, R: { c: "#7fd8ff", dur: 1.5, k: 1 }, SR: { c: "#c58bff", dur: 1.7, k: 2 },
  SSR: { c: "#ffd54a", dur: 1.9, k: 3 }, SECRET: { c: "#ff5fd2", dur: 2.2, k: 4 },
};
const BLUE = "#7fd8ff", PURPLE = "#c58bff", GOLD = "#ffd54a";
const CLRS = ["#ff8fc8", "#ffd54a", "#8fe1ff", "#c58bff", "#fff", "#7bffb0"];
const FRAMES = 9;

type Part = { k: number; x: number; y: number; vx: number; vy: number; l: number; m?: number; s: number; w?: number; h?: number; a?: number; d?: number; c: string };
type Ring = { r: number; a: number; c: string };
type St = { ch: number; col: string; rb: number; rays: number; beam: number; shake: number; pop: number; conf: number; soft: number; fw: number; kira: number; sec: number; fwi: number; tc: number };

export function GiftReveal({ rarity, onDone }: { rarity: Rarity; onDone: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const banRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(0);
  const [call, setCall] = useState("");
  const [cine, setCine] = useState(false);
  const [banner, setBanner] = useState<{ b: string; sp: string; ms: number; n: number } | null>(null);
  const [started, setStarted] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!started) return;
    const canvas0 = cv.current, boxEl0 = boxRef.current, stage0 = stageRef.current, dimEl0 = dimRef.current, flashEl0 = flashRef.current;
    if (!canvas0 || !boxEl0 || !stage0 || !dimEl0 || !flashEl0) return;
    const canvas: HTMLCanvasElement = canvas0, boxEl: HTMLDivElement = boxEl0, stage: HTMLDivElement = stage0, dimEl: HTMLDivElement = dimEl0, flashEl: HTMLDivElement = flashEl0;
    const g0 = canvas.getContext("2d");
    if (!g0) return;
    const g: CanvasRenderingContext2D = g0;
    const it = TIERS[rarity], k = it.k, ss = k >= 3, sec = k === 4;
    const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rd = Math.random, rn = () => rd() * 2 - 1;
    let dead = false, raf = 0, t = 0, W = 0, H = 0, cx = 0, cy = 0, R = 0;
    const timers: number[] = [];
    function size() {
      if (!canvas || !boxEl || !g) return;
      const d = Math.min(devicePixelRatio || 1, 1.5);
      W = innerWidth; H = innerHeight; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
      const r = boxEl.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = Math.min(W, H) * 0.36;
    }
    size(); addEventListener("resize", size);
    // 音（効果音の設定がオフなら鳴らさない）
    let AC: AudioContext | null = null;
    const au = () => { if (!AC) { try { AC = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(); } catch { /* 音なし */ } } return AC; };
    function tone(f: number, d: number, o: { at?: number; type?: OscillatorType; to?: number; v?: number; a?: number } = {}) {
      const a = au(); if (!a || !sfxEnabled()) return;
      const t0 = a.currentTime + (o.at ?? 0), os = a.createOscillator(), gn = a.createGain();
      os.type = o.type ?? "sine"; os.frequency.setValueAtTime(f, t0); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t0 + d);
      gn.gain.setValueAtTime(0.0001, t0); gn.gain.exponentialRampToValueAtTime(o.v ?? 0.1, t0 + (o.a ?? 0.01)); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      os.connect(gn); gn.connect(a.destination); os.start(t0); os.stop(t0 + d + 0.05);
    }
    function arp(base: number, n: number, step: number, dur: number, type?: OscillatorType) {
      const sc = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
      for (let i = 0; i < n; i++) tone(base * Math.pow(2, sc[i % sc.length] / 12), dur, { at: i * step, type: type ?? "triangle", v: 0.09 });
    }
    const S: St = { ch: 0, col: "#ffffff", rb: 0, rays: 0, beam: 0, shake: 0, pop: 0, conf: 0, soft: 0, fw: 0, kira: 0, sec: 0, fwi: 28, tc: 0 };
    let P: Part[] = [], Rg: Ring[] = [];
    const stars = Array.from({ length: 38 }, () => ({ x: rd(), y: rd(), p: rd() * 6, s: 2 + rd() * 3 }));
    const col = () => (S.rb ? `hsl(${(t * 220) % 360},100%,78%)` : S.col);
    function ring(r: number, rot: number, dash: number[]) { if (!g) return; g.save(); g.rotate(rot); g.setLineDash(dash); g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.stroke(); g.restore(); }
    const push = (p: Partial<Part> & { k: number; c: string }) => { P.push({ x: 0, y: 0, vx: 0, vy: 0, l: 60, s: 4, ...p }); };
    function wave(n: number, c: string) { for (let i = 0; i < n; i++) Rg.push({ r: 20 - i * 30, a: 1, c: i % 2 ? "#fff" : c }); }
    function sparks(n: number, v: number, cols: string[], x = cx, y = cy) {
      for (let i = 0; i < n; i++) { const a = rd() * 6.283, m = (0.3 + rd()) * v; push({ k: 0, x, y, vx: Math.cos(a) * m, vy: Math.sin(a) * m - 2, l: 90 + rd() * 70, s: 3 + rd() * 6, c: cols[i % cols.length] }); }
    }
    function cracker(n: number) {
      tone(2200, 0.06, { type: "square", v: 0.1 }); tone(900, 0.2, { type: "sawtooth", v: 0.06, to: 200 });
      [0, W].forEach((x) => { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (x ? -1 : 1) * (0.15 + rd() * 0.7), v = 6 + rd() * 7;
        push({ k: 0, x, y: H, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 150 + rd() * 60, s: 4 + rd() * 6, c: CLRS[i % 6] });
        if (i % 3 === 0) push({ k: 0, x, y: H, vx: Math.cos(a) * v * 0.9, vy: Math.sin(a) * v * 0.9, l: 190, s: 3, h: 14 + rd() * 12, c: CLRS[(i + 2) % 6] }); } });
    }
    function kira(n: number) { for (let i = 0; i < n; i++) { const a = rd() * 6.283, d = rd() * R * 1.7, l = 50 + rd() * 50; push({ k: 4, x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, l, m: l, s: 6 + rd() * 14, c: rd() < 0.5 ? "#fff" : CLRS[i % 6] }); } }
    function frameLoop(ms: number) {
      if (dead || !g) return;
      t = ms / 1000; g.clearRect(0, 0, W, H); g.globalAlpha = 1;
      stars.forEach((s) => { g.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.3 + s.p)); g.fillStyle = "#fff"; const x = s.x * W, y = (s.y * H + t * 7) % H; g.fillRect(x - s.s / 2, y - 1, s.s, 2); g.fillRect(x - 1, y - s.s / 2, 2, s.s); });
      const c = col();
      if (S.rays > 0.01) { const L = Math.max(W, H); g.save(); g.translate(cx, cy); g.rotate(t * 0.35); g.globalAlpha = S.rays * 0.45; g.fillStyle = c;
        for (let i = 0; i < 14; i++) { g.rotate(6.2832 / 14); g.beginPath(); g.moveTo(0, 0); g.lineTo(L, -34); g.lineTo(L, 34); g.fill(); } g.restore(); }
      if (S.sec > 0.01) {
        g.save(); g.translate(cx, cy); g.rotate(-t * 0.6); g.globalAlpha = 0.22 * S.sec;
        for (let i = 0; i < 10; i++) { g.rotate(Math.PI / 5); g.fillStyle = `hsl(${(t * 150 + i * 36) % 360},100%,72%)`; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.max(W, H), -50); g.lineTo(Math.max(W, H), 50); g.fill(); } g.restore();
        for (let j = 0; j < 5; j++) { const px = W * (j + 0.5) / 5, pw = 14 + Math.abs(Math.sin(t * 2 + j)) * 26; g.globalAlpha = 0.2 * S.sec; g.fillStyle = `hsl(${(t * 120 + j * 70) % 360},100%,78%)`; g.fillRect(px - pw / 2, 0, pw, H); }
        g.globalAlpha = 1;
        if (S.sec > 0.5) { for (let gi = 0; gi < 2; gi++) push({ k: 2, x: rd() * W, y: -10, vy: 2 + rd() * 3, l: 9999, s: 4 + rd() * 4, w: rd() * 6, c: rd() < 0.6 ? "#ffd54a" : "#fff3a8" }); S.tc++; if (S.tc % 110 === 0) { cracker(40); wave(2, col()); } }
      }
      const gl = S.ch + S.soft + S.beam * 0.5;
      if (gl > 0.02) { const rr = R * (0.5 + Math.min(gl, 1.5) * 0.5), rg = g.createRadialGradient(cx, cy, 0, cx, cy, rr); rg.addColorStop(0, c); rg.addColorStop(1, "rgba(255,255,255,0)"); g.globalAlpha = Math.min(0.75, gl * 0.6); g.fillStyle = rg; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); g.globalAlpha = 1; }
      g.save(); g.translate(cx, cy); g.strokeStyle = c; g.globalAlpha = 0.3 + S.ch * 0.7; g.lineWidth = 3;
      const sp = 1 + S.ch * 7; ring(R, t * 0.3 * sp, [10, 14]); ring(R * 0.84, -t * 0.45 * sp, [3, 9]); ring(R * 0.5, t * 0.6 * sp, [18, 10]);
      g.lineWidth = 2; g.setLineDash([]); g.rotate(t * 0.2 * sp);
      for (let kk = 0; kk < 2; kk++) { g.beginPath(); for (let j = 0; j < 3; j++) { const an = (j * 2 + kk) * Math.PI / 3; g.lineTo(Math.cos(an) * R * 0.84, Math.sin(an) * R * 0.84); } g.closePath(); g.stroke(); }
      g.restore();
      if (S.beam > 0.01) { const w = 30 + S.beam * 90, gr = g.createLinearGradient(0, 0, 0, cy); gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(1, "#fff");
        g.globalAlpha = S.beam * 0.6; g.fillStyle = c; g.fillRect(cx - w, 0, w * 2, cy); g.globalAlpha = S.beam; g.fillStyle = gr; g.fillRect(cx - w / 2, 0, w, cy); S.beam *= 0.965; }
      Rg = Rg.filter((r) => { r.r += 10; r.a -= 0.014; if (r.a <= 0) return false; g.globalAlpha = r.a; g.strokeStyle = r.c; g.lineWidth = 2 + r.a * 8; g.setLineDash([]); g.beginPath(); g.arc(cx, cy, r.r, 0, 6.2832); g.stroke(); return true; });
      if (S.ch > 0 && S.ch < 1 && rd() < S.ch * 1.1) push({ k: 1, a: rd() * 6.28, d: Math.min(W, H) * 0.65, s: 3 + rd() * 3, c });
      else if (!S.ch && rd() < 0.05 + S.soft * 0.5) push({ k: 0, x: cx + rn() * 90, y: cy, vx: rn() * 0.4, vy: -1 - rd() * 1.5, l: 70, s: 3 + rd() * 2, c: rd() < 0.5 ? "#fff" : c });
      if (S.kira > 0) for (let q = 0, nq = Math.ceil(S.kira * 2); q < nq; q++) if (rd() < Math.min(1, S.kira)) { const l2 = 40 + rd() * 40; push({ k: 4, x: rd() * W, y: rd() * H, l: l2, m: l2, s: 6 + rd() * 12, c: rd() < 0.5 ? "#fff" : c }); }
      if (S.fw > 0) { S.fw--; if (S.fw % S.fwi === 0) sparks(S.fwi < 20 ? 90 : 45, S.fwi < 20 ? 8 : 6, ["#ff8fc8", "#ffd54a", "#8fe1ff", "#fff"], rd() * W, rd() * H * 0.55); }
      if (S.conf > 0) { S.conf--; if (S.conf % 2 === 0) push({ k: 2, x: rd() * W, y: -10, vy: 1.6 + rd() * 2, l: 9999, s: 4 + rd() * 4, w: rd() * 6, c: CLRS[(rd() * 5) | 0] }); }
      if (P.length > 2200) P.splice(0, P.length - 2200);
      P = P.filter((p) => {
        if (p.k === 4) { p.l--; if (p.l <= 0) return false; const z = Math.sin(p.l / (p.m ?? 1) * Math.PI) * p.s; g.globalAlpha = 1; g.fillStyle = p.c; g.fillRect(p.x - z, p.y - 1.5, z * 2, 3); g.fillRect(p.x - 1.5, p.y - z, 3, z * 2); return true; }
        if (p.k === 1) { p.d = (p.d ?? 0) - (2 + (p.d ?? 0) * 0.05); p.a = (p.a ?? 0) + 0.07; p.x = cx + Math.cos(p.a) * p.d; p.y = cy + Math.sin(p.a) * p.d; if (p.d < 14) return false; g.globalAlpha = 1; }
        else { if (p.k === 0) { p.vy += 0.07; p.vx *= 0.99; p.l--; } p.x += p.vx + (p.k === 2 ? Math.sin(t * 3 + (p.w ?? 0)) : 0); p.y += p.vy; if (p.l <= 0 || p.y > H + 20) return false; g.globalAlpha = Math.min(1, p.l / 25); }
        g.fillStyle = p.c;
        if (p.k === 2) { g.save(); g.translate(p.x, p.y); g.rotate(t * 4 + (p.w ?? 0)); g.fillRect(-p.s, -p.s / 3, p.s * 2, p.s * 0.66); g.fillRect(-p.s / 3, -p.s, p.s * 0.66, p.s * 2); g.restore(); }
        else g.fillRect(p.x, p.y, p.s, p.h ?? p.s);
        return true;
      });
      g.globalAlpha = 1;
      const w = RM ? 0 : S.ch; S.pop *= 0.9;
      boxEl.style.transform = `translate(${Math.sin(t * (14 + w * 50)) * w * 9 + rn() * w * 3}px,${Math.sin(t * 2) * 6 * (1 - S.ch) - Math.abs(Math.sin(t * (9 + w * 30))) * w * 12}px) rotate(${Math.sin(t * (11 + w * 45)) * w * 7}deg) scale(${1 + S.ch * 0.1 + S.pop * 0.25 + Math.sin(t * (16 + w * 40)) * w * 0.03})`;
      if (S.shake > 0.3 && !RM) { stage.style.transform = `translate(${rn() * S.shake}px,${rn() * S.shake}px)`; S.shake *= 0.92; } else if (stage.style.transform) { stage.style.transform = ""; S.shake = 0; }
      raf = requestAnimationFrame(frameLoop);
    }
    raf = requestAnimationFrame(frameLoop);

    class Stop extends Error {}
    const wait = (ms: number) => new Promise<void>((ok, ng) => { timers.push(window.setTimeout(() => (dead ? ng(new Stop()) : ok()), ms)); });
    const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(() => { if (!dead) fn(); }, ms)); };
    const fxs = (c: string, big: boolean) => { flashEl.style.background = c; flashEl.style.transition = "none"; flashEl.style.opacity = big ? "1" : ".55"; void flashEl.offsetWidth; flashEl.style.transition = `opacity ${big ? 1100 : 700}ms ease-out`; flashEl.style.opacity = "0"; };
    const ease = (key: "soft", to: number, ms: number) => { const f = S[key], t0 = performance.now(); return new Promise<void>((ok) => { (function st() { if (dead) return ok(); const p = Math.min(1, (performance.now() - t0) / ms); S[key] = f + (to - f) * p; if (p < 1) requestAnimationFrame(st); else ok(); })(); }); };
    const dim = (v: number) => { dimEl.style.opacity = String(v); };
    function den(z: number, c: string) {
      S.col = c; S.pop = 0.6 * z; S.shake = Math.max(S.shake, 7 * z); wave(z > 1.5 ? 3 : 1, c); fxs(c, z > 2); sparks(Math.round(14 * z), 3 + z * 2, [c, "#fff"]);
      tone(160, 0.55, { to: 40, v: 0.3 }); tone(80, 0.4, { type: "square", v: 0.07 }); tone(1100 + z * 120, 0.25, { type: "triangle", v: 0.06, at: 0.02 });
      if (navigator.vibrate) navigator.vibrate(30 * z);
    }
    async function roll(n: number, c: string) {
      for (let i = 0; i < n; i++) { const p = i / n; S.col = c; S.shake = Math.max(S.shake, 5 + p * 14); S.pop = 0.2 + p * 0.35; tone(200 + p * 500, 0.09, { type: "square", v: 0.1 }); tone(110 + p * 90, 0.12, { to: 60, v: 0.18 }); sparks(4 + i, 3 + p * 4, [c, "#fff"]); await wait(230 - p * 170); }
    }
    const say = (s: string) => setCall(s);
    async function run() {
      const au0 = au(); if (au0) void au0.resume();
      say("魔力が集まっていく……"); tone(180, it.dur, { to: 1500, type: "sawtooth", v: 0.04, a: it.dur * 0.95 });
      const t0 = performance.now(); let tk = 0;
      await new Promise<void>((ok) => { (function step() {
        if (dead) return ok();
        const p = (performance.now() - t0) / (it.dur * 1000); S.ch = Math.min(1, p); dim(Math.min(1, p) * 0.25);
        if (p > tk) { tk += 0.12 - p * 0.07; tone(500 + p * 900, 0.08, { type: "square", v: 0.025 }); tone(120 - p * 30, 0.14, { to: 55, v: 0.16 }); S.pop = Math.max(S.pop, 0.1 + p * 0.15); }
        if (p >= 1) ok(); else requestAnimationFrame(step);
      })(); });
      S.ch = 0; S.col = "#ffe3f4"; say("やわらかな光……"); tone(1047, 1.4, { v: 0.08 }); tone(1568, 1.4, { v: 0.05, at: 0.15 }); void ease("soft", 1, 900); await wait(1200);
      if (k === 0) { S.pop = 0.1; await wait(500); }
      else if (k === 1) { den(1, BLUE); say("！"); await wait(1300); }
      else if (k === 2) { den(1, PURPLE); await wait(900); den(2.4, PURPLE); S.kira = 0.35; sparks(80, 5, [PURPLE, "#fff", "#f0d8ff"]); say("！！"); await wait(1500); }
      else if (k === 3) {
        den(1, GOLD); S.kira = 0.4; await wait(900); say("……！？"); setCine(true); dim(0.6); await roll(12, GOLD);
        den(3.4, GOLD); S.kira = 1; cracker(90); later(() => cracker(70), 700); sparks(140, 8, [GOLD, "#fff"]); say("！！！"); arp(523, 6, 0.06, 0.5); await wait(1700);
      } else {
        S.kira = 0.5; den(1, "#ff8fc8"); await wait(600); den(1.5, BLUE); await wait(520); den(2, PURPLE); await wait(480); den(2.6, GOLD); await wait(500);
        setCine(true); dim(0.75); S.rb = 1; S.sec = 0.4; say("な……なにこれ……！？"); await roll(22, "#fff");
        den(4.5, "#fff"); S.kira = 2; S.sec = 1; S.fwi = 10; cracker(120); sparks(220, 11, CLRS); S.conf = 900; S.fw = 1800; say("！！！！！"); arp(392, 12, 0.06, 0.6); arp(784, 10, 0.08, 0.7, "sine");
        await wait(450); cracker(100); await wait(450); cracker(100); await wait(450); cracker(100); await wait(600);
      }
      dim(0); S.col = k === 1 ? BLUE : k === 2 ? PURPLE : k >= 3 ? GOLD : "#ffd6f0"; if (sec) S.rb = 1; void ease("soft", 0, 3000); say("ギフトが開く……");
      for (let i = 1; i < FRAMES; i++) {
        setFrame(i);
        if (i === 4) {
          S.rays = 1; S.beam = 1; S.pop = 1.2; S.shake = sec ? 40 : ss ? 30 : k ? 16 : 8; fxs("#fff", true);
          wave(sec ? 5 : ss ? 4 : k + 1, it.c); sparks(sec ? 420 : ss ? 200 : k ? 100 : 50, ss ? 10 : 7, [it.c, "#fff", "#ffd54a"]);
          if (ss && !sec) S.conf = 300; if (k === 2) S.conf = 70; if (ss) { cracker(sec ? 110 : 80); kira(sec ? 260 : 90); } else if (k === 2) kira(40);
          if (sec) { [400, 900, 1400].forEach((d) => later(() => { cracker(90); kira(120); wave(3, "#fff"); }, d)); [523, 659, 784, 1046].forEach((f) => tone(f, 2.4, { type: "triangle", v: 0.07, at: 0.1 })); }
          if (navigator.vibrate) navigator.vibrate(ss ? [60, 40, 120] : [40]);
          say(""); tone(120, 0.7, { to: 40, type: "sine", v: 0.25 });
          if (sec) { arp(523, 16, 0.07, 1); arp(1046, 12, 0.09, 0.9, "sine"); arp(262, 8, 0.14, 1.2); } else if (ss) { arp(523, 11, 0.08, 0.9); arp(1046, 8, 0.1, 0.8, "sine"); } else arp(k === 2 ? 659 : k === 1 ? 587 : 523, k * 2 + 4, 0.07, 0.5);
          if (sec) { setBanner({ b: "SECRET", sp: "シークレット・アイテム", ms: 2800, n: Date.now() }); tone(1568, 1.6, { v: 0.12 }); arp(1046, 8, 0.12, 0.9, "sine"); }
          else if (ss) { setBanner({ b: "SSR", sp: "伝説のアイテム", ms: 1800, n: Date.now() }); tone(1568, 1.2, { v: 0.12 }); }
        }
        await wait(i < 8 ? 260 : 300);
      }
      await wait(sec ? 1500 : ss ? 500 : 300);
    }
    stopRef.current = () => { dead = true; };
    run().then(() => { if (!dead) doneRef.current(); }).catch((e) => { if (!(e instanceof Stop)) doneRef.current(); });
    return () => { dead = true; cancelAnimationFrame(raf); timers.forEach(clearTimeout); removeEventListener("resize", size); stage.style.transform = ""; void AC?.close().catch(() => {}); };
  }, [started, rarity]);

  const skip = () => { stopRef.current(); doneRef.current(); };
  return (
    <div role="dialog" aria-label="ガチャの演出" className="fixed inset-0 z-50 overflow-hidden" style={{ background: "radial-gradient(circle at 50% 45%, #f6cdea, #c9b4f4)" }}>
      <div ref={stageRef} className="relative flex h-full flex-col items-center justify-center gap-3 p-4">
        <canvas ref={cv} className="pointer-events-none absolute inset-0 z-[1] h-full w-full" />
        <p className="z-[3] text-xl font-extrabold tracking-widest text-[#4a2a6e]">魔法のギフトボックス</p>
        <p key={call} className="gacha-pop z-[3] min-h-[1.6em] text-lg font-bold tracking-wider text-[#4a2a6e]" aria-live="polite">{call}</p>
        <div ref={boxRef} className="relative z-[3] w-[min(80vw,380px)]" style={{ aspectRatio: "468/333", filter: "drop-shadow(0 10px 14px rgba(120,60,160,.35))", willChange: "transform" }}>
          {Array.from({ length: FRAMES }, (_, i) => (
            <img key={i} src={`/gacha/box/f${i}.png`} alt="" draggable={false} className="absolute inset-0 h-full w-full" style={{ imageRendering: "pixelated", visibility: frame === i ? "visible" : "hidden" }} />
          ))}
        </div>
        {!started
          ? <button type="button" onClick={() => setStarted(true)} className="z-[3] rounded-full border-[3px] border-[#4a2a6e] bg-[#ff8fc8] px-8 py-3 text-lg font-extrabold text-[#4a1a4e] active:translate-y-px">タップしてギフトを開けよう</button>
          : <button type="button" onClick={skip} className="z-[3] p-2 text-sm text-[#4a2a6e]/70 underline">スキップ</button>}
      </div>
      <div ref={dimRef} className="pointer-events-none fixed inset-0 z-[2] opacity-0" style={{ background: "radial-gradient(circle at 50% 45%, rgba(10,0,30,.15), rgba(10,0,30,.9) 75%)" }} />
      <div className="fixed inset-x-0 top-0 z-[7] h-[13vh] bg-black transition-transform duration-1000" style={{ transform: cine ? "none" : "translateY(-100%)" }} />
      <div className="fixed inset-x-0 bottom-0 z-[7] h-[13vh] bg-black transition-transform duration-1000" style={{ transform: cine ? "none" : "translateY(100%)" }} />
      <div ref={flashRef} className="pointer-events-none fixed inset-0 z-[8] bg-white opacity-0" />
      {banner && (
        <div key={banner.n} ref={banRef} className="gift-ban pointer-events-none fixed inset-x-0 top-1/2 z-[9] text-center" style={{ animationDuration: `${banner.ms}ms` }}>
          <b className="gift-ban-b block font-normal leading-none" style={{ fontSize: "clamp(64px,22vw,150px)" }}>{banner.b}</b>
          <span className="text-[clamp(16px,4.5vw,24px)] tracking-[.3em] text-white" style={{ textShadow: "0 0 10px #ff8fc8" }}>{banner.sp}</span>
        </div>
      )}
    </div>
  );
}
