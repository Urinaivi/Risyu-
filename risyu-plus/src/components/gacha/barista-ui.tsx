"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { findItem, type Catalog, type Drink, type Taste } from "@/lib/gacha/barista";

// バリスタEveryday：ゲーム画面の部品（かわいいカフェ風）。画面いっぱい・横向き前提
export const INK = "#6b4234";
const PANEL = "border-2 border-[#e8c9bb] bg-[#fff4ee]/95 shadow-[0_3px_0_#d9b4a4]";

export const SCENES = {
  counter: { src: "/barista/counter.webp", ar: 1619 / 971, cut: 52 },   // 三人称：カウンターのむこうに、自分のアバター
  cafe: { src: "/barista/cafe.webp", ar: 1672 / 941, cut: 70.5 },       // 一人称：カウンターごしに、お客さん
} as const;
export type SceneKey = keyof typeof SCENES;

/** 画面いっぱいの背景。カウンターのラインが画面の 62% の高さにくるように置く。children は背景の上（カウンターの後ろ側）に出る */
export function SceneBox({ kind, children, dim = 0 }: { kind: SceneKey; children?: ReactNode; dim?: number }) {
  const sc = SCENES[kind];
  const pix = { imageRendering: "pixelated" } as const;
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#ead9cf]">
      <div className="absolute left-1/2" style={{ top: "62%", width: `max(100vw, calc(100dvh * ${sc.ar}))`, aspectRatio: String(sc.ar), transform: `translate(-50%, -${sc.cut}%)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sc.src} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none" style={pix} />
        {children}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sc.src} alt="" aria-hidden draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none" style={{ ...pix, clipPath: `inset(${sc.cut}% 0 0 0)` }} />
      </div>
      {dim > 0 && <div className="absolute inset-0" style={{ background: `rgba(70,40,30,${dim})` }} />}
    </div>
  );
}

/** 全画面。縦向きのときは「横にしてね」を出す（縦のままでも遊べる） */
export function Screen({ children }: { children: ReactNode }) {
  const [portraitOk, setPortraitOk] = useState(false);
  return (
    <div className="fixed inset-0 z-[100] select-none overflow-hidden text-[#6b4234]" style={{ touchAction: "manipulation" }}>
      {children}
      {!portraitOk && (
        <div className="absolute inset-0 z-[120] hidden flex-col items-center justify-center gap-4 bg-[#fff4ee]/95 p-6 text-center portrait:flex">
          <p className="text-5xl" aria-hidden>📱↻</p>
          <p className="text-lg font-extrabold">スマホを横向きにしてね</p>
          <p className="text-sm">バリスタEverydayは、横向きがあそびやすいよ</p>
          <button type="button" onClick={() => setPortraitOk(true)} className="min-h-12 rounded-full border-2 border-[#e8c9bb] bg-white px-6 text-sm font-bold">このまま（縦）であそぶ</button>
        </div>
      )}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl ${PANEL} ${className}`}>{children}</div>;
}
export function Pill({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-full ${PANEL} px-4 py-2 text-center text-sm font-extrabold ${className}`}>{children}</div>;
}
export function Badge({ children }: { children: ReactNode }) {
  return <div className={`rounded-2xl ${PANEL} px-3 py-1.5 text-sm font-extrabold`}>{children}</div>;
}
export function GameBtn({ children, onClick, disabled, busy, className = "", variant = "main" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; busy?: boolean; className?: string; variant?: "main" | "sub" }) {
  return (
    <button type="button" disabled={disabled || busy} onClick={onClick}
      className={`min-h-12 rounded-full px-6 text-base font-extrabold active:translate-y-0.5 disabled:opacity-45 ${variant === "main" ? "border-2 border-[#d9779a] bg-gradient-to-b from-[#f7a8c0] to-[#e9799f] text-white shadow-[0_3px_0_#c45b80] [text-shadow:0_1px_0_#c45b80]" : `${PANEL} text-[#6b4234]`} ${className}`}>
      {busy ? "…" : children}
    </button>
  );
}
export function BackBtn({ onClick, label = "もどる" }: { onClick: () => void; label?: string }) {
  return <button type="button" aria-label={label} onClick={onClick} className={`flex h-11 min-w-11 items-center justify-center rounded-2xl ${PANEL} px-3 text-lg font-extrabold`}>←</button>;
}
export function Bubble({ children, className = "", onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  const cls = `gacha-pop relative rounded-[1.6rem] ${PANEL} px-5 py-3 text-left text-base font-bold leading-snug ${className}`;
  return onClick ? <button type="button" onClick={onClick} className={cls}>{children}</button> : <div className={cls}>{children}</div>;
}
export function Sprite({ n, name, className = "", style }: { n: number; name: string; className?: string; style?: React.CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/barista/c${n}.png`} alt={name} draggable={false} className={`select-none ${className}`} style={{ imageRendering: "pixelated", ...style }} />;
}

// ---- ドリンクの見た目（材料にあわせて変わる） ----
const SYRUP_COL: Record<string, string> = { vanilla: "#f5e6b8", caramel: "#c98a3c", brownsugar: "#a8652e", hazelnut: "#b98a5a", kuromitsu: "#3b2a20", lavender: "#b8a2e0" };
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
export function DrinkCup({ d, taste, level, className = "", catalog }: { d: Drink; taste: Taste; level: number; className?: string; catalog?: Catalog }) {
  const cold = d.base === "cold", hasMilk = d.milk !== "none";
  const liquid = mix([74, 44, 30], [232, 200, 160], Math.min(0.9, (taste.milk / 100) * 1.05 + (hasMilk ? 0.2 : 0)));
  const topY = 118 - 88 * Math.min(1, Math.max(0.05, level));
  const top = findItem("topping", d.topping, catalog), syrup = SYRUP_COL[d.syrup];
  return (
    <svg viewBox="0 0 140 150" className={className} aria-label="いまのドリンク" role="img">
      <defs><clipPath id="cup"><path d="M30 28 H106 L98 124 Q97 132 88 132 H48 Q39 132 38 124 Z" /></clipPath></defs>
      <ellipse cx="68" cy="140" rx="52" ry="8" fill="#b58c78" opacity=".55" />
      {!cold && <path d="M104 48 q26 4 22 28 q-3 20 -24 20" fill="none" stroke="#f3e4da" strokeWidth="9" strokeLinecap="round" />}
      <g clipPath="url(#cup)">
        <rect x="20" y="20" width="100" height="120" fill="#ffffff" opacity=".35" />
        <rect x="20" y={topY} width="100" height={140 - topY} fill={liquid} style={{ transition: "all .4s" }} />
        {syrup && <path d={`M34 ${topY + 8} q20 14 40 0 t40 0 M36 ${topY + 26} q20 14 40 0 t40 0`} fill="none" stroke={syrup} strokeWidth="5" opacity=".85" />}
        {hasMilk && <rect x="20" y={topY} width="100" height="9" fill="#fff7ea" opacity=".95" />}
        {cold && [[48, 62, 14], [70, 52, 15], [86, 74, 13]].map(([x, y, s], i) => <rect key={i} x={x} y={Math.max(y, topY + 2)} width={s} height={s} rx="3" fill="#fff" opacity=".55" transform={`rotate(${i * 12 - 10} ${x} ${y})`} />)}
      </g>
      <path d="M30 28 H106 L98 124 Q97 132 88 132 H48 Q39 132 38 124 Z" fill="none" stroke="#fff" strokeWidth="4" opacity=".9" />
      <path d="M30 28 H106 L98 124 Q97 132 88 132 H48 Q39 132 38 124 Z" fill="none" stroke="#c9a999" strokeWidth="1.5" />
      {d.topping !== "none" && top && <text x="68" y={topY - 1} textAnchor="middle" fontSize="22">{top.emoji}</text>}
      {!cold && level > 0.3 && <g stroke="#fff" strokeWidth="3" fill="none" opacity=".7" strokeLinecap="round"><path className="peek-steam" d="M52 16 q-6 -8 0 -14" /><path className="peek-steam" style={{ animationDelay: ".5s" }} d="M72 14 q-6 -8 0 -14" /></g>}
    </svg>
  );
}
