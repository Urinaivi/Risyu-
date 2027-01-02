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

// ---- ドリンクの見た目（りなさんのドット絵＋中身はコードで描く） ----
const SYRUP_COL: Record<string, string> = { vanilla: "#f5e6b8", caramel: "#c98a3c", brownsugar: "#a8652e", hazelnut: "#b98a5a", kuromitsu: "#3b2a20", lavender: "#b8a2e0" };
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
const ICE_POS = [{ l: 20, b: 0.0, i: 0, w: 30 }, { l: 46, b: 0.0, i: 3, w: 33 }, { l: 62, b: 0.0, i: 1, w: 28 }];
/** level：0〜1（中身の量）。アイスはガラス、ホットはカップ。絵は /public/barista/dr-*.png（りなさん作） */
export function DrinkCup({ d, taste, level, className = "", catalog }: { d: Drink; taste: Taste; level: number; className?: string; catalog?: Catalog }) {
  void catalog;
  const cold = d.base === "cold", hasMilk = d.milk !== "none";
  const lv = Math.min(1, Math.max(0, level));
  const liquid = mix([74, 44, 30], [214, 168, 120], Math.min(0.95, (taste.milk / 100) * 1.05 + (hasMilk ? 0.15 : 0)));
  const syrup = SYRUP_COL[d.syrup];
  const img = (n: string, st: React.CSSProperties, extra = "") => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/barista/dr-${n}.png`} alt="" draggable={false} className={`absolute select-none ${extra}`} style={{ imageRendering: "pixelated", ...st }} />
  );
  const discN = hasMilk ? (taste.milk > 62 ? 3 : taste.milk > 36 ? 1 : 2) : 0;
  const whip = d.topping === "whip";
  return (
    <div className={`relative aspect-[103/130] ${className}`} role="img" aria-label="いまのドリンク">
      <div className="absolute inset-x-[6%] bottom-0 h-[6%] rounded-[50%] bg-[#b58c78]/50" />
      {cold ? (
        <div className="absolute inset-x-0 bottom-[4%] top-[8%]">
          {img("glass", { inset: 0, width: "100%", height: "100%" })}
          <div className="absolute inset-0 overflow-hidden" style={{ WebkitMaskImage: "url(/barista/dr-glass-in.png)", maskImage: "url(/barista/dr-glass-in.png)", WebkitMaskSize: "100% 100%", maskSize: "100% 100%" }}>
            <div className="absolute inset-x-0 bottom-0" style={{ height: `${6 + lv * 72}%`, background: liquid, mixBlendMode: "multiply", transition: "height .25s" }}>
              {syrup && <div className="absolute inset-x-0 top-[18%] h-[3px] opacity-80" style={{ background: syrup }} />}
              {syrup && <div className="absolute inset-x-0 top-[48%] h-[3px] opacity-80" style={{ background: syrup }} />}
            </div>
            {hasMilk && lv > 0.2 && <div className="absolute inset-x-0" style={{ bottom: `${6 + lv * 72 - 9}%`, height: "9%", background: "#fff7ea", opacity: 0.95, transition: "bottom .25s" }} />}
          </div>
          {lv > 0.25 && ICE_POS.map((c, k) => img(`ice${c.i}`, { left: `${c.l}%`, width: `${c.w}%`, bottom: `${6 + lv * 72 - 10 + (k % 2) * 4}%` }, "pointer-events-none"))}
        </div>
      ) : (
        <>
          {img("cup", { left: 0, bottom: "4%", width: "100%" })}
          {lv > 0.12 && img(`disc${discN}`, { left: "49%", bottom: "41%", width: `${20 + lv * 45}%`, transform: "translateX(-50%) scaleY(.42)", opacity: Math.min(1, lv * 2) })}
        </>
      )}
      {whip && img("whip", { left: "30%", width: "40%", top: cold ? "-2%" : "-4%" }, "pointer-events-none")}
      {!whip && d.topping !== "none" && <span className="absolute left-1/2 top-[2%] -translate-x-1/2 text-2xl" aria-hidden>{findItem("topping", d.topping, catalog)?.emoji}</span>}
      {!cold && lv > 0.3 && <svg viewBox="0 0 40 20" className="pointer-events-none absolute left-[28%] top-[-6%] w-[40%]" aria-hidden><g stroke="#fff" strokeWidth="2.5" fill="none" opacity=".75" strokeLinecap="round"><path className="peek-steam" d="M10 18 q-5 -7 0 -14" /><path className="peek-steam" style={{ animationDelay: ".5s" }} d="M24 17 q-5 -7 0 -14" /></g></svg>}
    </div>
  );
}

/** 出来上がりの1杯（アイスは、りなさんの「入りガラス」の絵。ホットはカップ） */
export function ServedDrink({ d, taste, className = "", catalog }: { d: Drink; taste: Taste; className?: string; catalog?: Catalog }) {
  if (d.base !== "cold") return <DrinkCup d={d} taste={taste} level={0.85} className={className} catalog={catalog} />;
  const n = d.milk === "none" ? 0 : taste.milk > 62 ? 3 : taste.milk > 36 ? 1 : 2;
  return (
    <div className={`relative aspect-[103/130] ${className}`} role="img" aria-label="出来上がりのドリンク">
      <div className="absolute inset-x-[6%] bottom-0 h-[6%] rounded-[50%] bg-[#b58c78]/50" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/barista/dr-full${n}.png`} alt="" draggable={false} className="absolute bottom-[4%] left-0 w-full select-none" style={{ imageRendering: "pixelated" }} />
      {d.topping === "whip" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/barista/dr-whip.png" alt="" draggable={false} className="absolute left-[30%] top-[-2%] w-[40%] select-none" style={{ imageRendering: "pixelated" }} />)}
    </div>
  );
}
