"use client";
import type { CSSProperties } from "react";

/**
 * 道具の絵（いまは、コードで描いた仮のイラスト）。
 * りなさんの絵ができたら、/public/barista/ に画像を置いて、下の ART に、そのパスを書くだけで入れかわります。
 *   mill       ：コーヒーミルの本体（ハンドルはふくまない）
 *   millHandle ：ミルのハンドル（回る部分。回転の中心を、画像の中心にしてください）
 *   pot        ：お湯をいれるポット（口を左向きに）
 *   milkPot    ：ミルクのピッチャー（口を左向きに）
 * null のままなら、仮のイラストが出ます。
 */
export const ART: { mill: string | null; millHandle: string | null; pot: string | null; milkPot: string | null } = { mill: null, millHandle: null, pot: null, milkPot: null };

const pix: CSSProperties = { imageRendering: "pixelated" };

/** コーヒーミル。angle：ハンドルの角度（度） */
export function MillArt({ angle, className = "", rootRef }: { angle: number; className?: string; rootRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={rootRef} className={`relative ${className}`} style={{ aspectRatio: "1 / 1" }} aria-hidden>
      {ART.mill ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ART.mill} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-contain" style={pix} />
      ) : (
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
          <path d="M22 18 H78 L68 40 H32 Z" fill="#c9a07a" stroke="#6b4234" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="30" y="40" width="40" height="8" rx="2" fill="#8a5a3c" stroke="#6b4234" strokeWidth="2.5" />
          <rect x="26" y="48" width="48" height="34" rx="5" fill="#e0b48a" stroke="#6b4234" strokeWidth="2.5" />
          <rect x="34" y="82" width="32" height="10" rx="3" fill="#8a5a3c" stroke="#6b4234" strokeWidth="2.5" />
          <circle cx="50" cy="65" r="8" fill="#f3d9b8" stroke="#6b4234" strokeWidth="2" />
        </svg>
      )}
      <div className="absolute left-1/2 top-[17%] h-[34%] w-[60%]" style={{ transform: `translate(-50%,-50%) rotate(${angle}deg)`, transition: "transform .05s linear" }}>
        {ART.millHandle ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ART.millHandle} alt="" draggable={false} className="h-full w-full select-none object-contain" style={pix} />
        ) : (
          <svg viewBox="0 0 60 34" className="h-full w-full"><line x1="30" y1="17" x2="54" y2="17" stroke="#6b4234" strokeWidth="5" strokeLinecap="round" /><circle cx="54" cy="17" r="5.5" fill="#e9799f" stroke="#6b4234" strokeWidth="2" /><circle cx="30" cy="17" r="4" fill="#d9b25e" stroke="#6b4234" strokeWidth="2" /></svg>
        )}
      </div>
    </div>
  );
}

/** お湯のポット／ミルクのピッチャー（口が左）。pouring：注いでいる間、少しかたむく */
export function PotArt({ kind, pouring, className = "" }: { kind: "hot" | "milk"; pouring: boolean; className?: string }) {
  const src = kind === "hot" ? ART.pot : ART.milkPot;
  return (
    <div className={`relative ${className}`} style={{ aspectRatio: "1 / 1", transform: pouring ? "rotate(-22deg)" : "rotate(0deg)", transformOrigin: "20% 60%", transition: "transform .15s" }} aria-hidden>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-contain" style={pix} />
      ) : kind === "hot" ? (
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
          <path d="M10 34 L28 40 L28 48 L10 40 Z" fill="#c9d3d8" stroke="#6b4234" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M26 36 H72 Q80 36 80 46 V84 Q80 92 72 92 H34 Q26 92 26 84 Z" fill="#dfe7ea" stroke="#6b4234" strokeWidth="2.5" />
          <path d="M80 46 Q96 46 94 64 Q92 80 80 80" fill="none" stroke="#6b4234" strokeWidth="5" strokeLinecap="round" />
          <rect x="38" y="26" width="26" height="10" rx="4" fill="#e9799f" stroke="#6b4234" strokeWidth="2.5" />
          <rect x="32" y="52" width="14" height="30" rx="5" fill="#fff" opacity=".6" />
        </svg>
      ) : (
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
          <path d="M12 30 L28 36 L28 46 L12 38 Z" fill="#e6eaec" stroke="#6b4234" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M26 32 H70 L76 90 Q76 94 72 94 H30 Q26 94 26 90 Z" fill="#f3f5f6" stroke="#6b4234" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M72 44 Q92 44 90 62 Q88 78 74 78" fill="none" stroke="#6b4234" strokeWidth="5" strokeLinecap="round" />
          <rect x="32" y="56" width="36" height="30" rx="4" fill="#fff7ea" opacity=".9" />
        </svg>
      )}
    </div>
  );
}
