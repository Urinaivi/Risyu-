/* eslint-disable @next/next/no-img-element */
"use client";
import { useEffect, useState } from "react";
import { CANVAS_H, CANVAS_W, type Layer } from "@/lib/gacha/avatar";

// アバター：143×146 のキャンバスに、下から順にパーツを重ねる。位置・大きさ・角度は管理者が決めた値（ユーザーは動かせない）。
// 画像が読み込めなかったパーツだけ消えて、ほかは表示される。
// matchHair（初期は有効）：後ろ髪の色を、いま着けている前髪の色に合わせて表示する。前髪を替えれば、その色に変わる。元の絵は書き換えない。

type Hsl = { h: number; s: number; l: number };
const loaded = new Map<string, Promise<ImageData | null>>();
const tinted = new Map<string, string | null>();

function loadPixels(src: string): Promise<ImageData | null> {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => {
        try {
          const w = im.naturalWidth, h = im.naturalHeight;
          if (!w || !h || w * h > 4_000_000) { resolve(null); return; }
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          const g = c.getContext("2d", { willReadFrequently: true });
          if (!g) { resolve(null); return; }
          g.drawImage(im, 0, 0);
          resolve(g.getImageData(0, 0, w, h));
        } catch { resolve(null); }
      };
      im.onerror = () => resolve(null);
      im.src = src;
    });
    loaded.set(src, p);
  }
  return p;
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s, l };
}
function hslToRgb({ h, s, l }: Hsl): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
/** 絵の「いちばん多い色」あたり（透明な所は数えない）。平均だと、ハイライトや影に引っぱられるので、明るさでならべた真ん中あたりを取る */
function mainColor(img: ImageData): Hsl | null {
  const px: Hsl[] = [];
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 128) px.push(rgbToHsl(img.data[i], img.data[i + 1], img.data[i + 2]));
  if (px.length < 8) return null;
  px.sort((a, b) => a.l - b.l);
  const mid = px.slice(Math.floor(px.length * 0.35), Math.ceil(px.length * 0.65));
  const n = mid.length;
  let x = 0, y = 0, s = 0, l = 0;
  for (const m of mid) { x += Math.cos(m.h * 2 * Math.PI); y += Math.sin(m.h * 2 * Math.PI); s += m.s; l += m.l; }
  return { h: ((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1, s: s / n, l: l / n };
}

async function tintTo(backSrc: string, frontSrc: string): Promise<string | null> {
  const key = `${backSrc}|${frontSrc}`;
  if (tinted.has(key)) return tinted.get(key) ?? null;
  const [back, front] = await Promise.all([loadPixels(backSrc), loadPixels(frontSrc)]);
  let out: string | null = null;
  if (back && front) {
    const tgt = mainColor(front), src = mainColor(back);
    if (tgt && src) {
      const c = document.createElement("canvas"); c.width = back.width; c.height = back.height;
      const g = c.getContext("2d");
      if (g) {
        const d = new ImageData(new Uint8ClampedArray(back.data), back.width, back.height);
        const k = tgt.s / Math.max(src.s, 0.08);
        for (let i = 0; i < d.data.length; i += 4) {
          if (d.data[i + 3] === 0) continue;
          const p = rgbToHsl(d.data[i], d.data[i + 1], d.data[i + 2]);
          const n: Hsl = { h: tgt.h, s: Math.min(1, Math.max(0, src.s < 0.08 ? tgt.s * (0.6 + p.l * 0.4) : p.s * k)), l: Math.min(0.97, Math.max(0.03, p.l + (tgt.l - src.l))) };
          const [r, gr, b] = hslToRgb(n);
          d.data[i] = r; d.data[i + 1] = gr; d.data[i + 2] = b;
        }
        g.putImageData(d, 0, 0);
        out = c.toDataURL("image/png");
      }
    }
  }
  tinted.set(key, out);
  return out;
}

function useHairMatched(layers: Layer[], on: boolean): Layer[] {
  const back = layers.find((l) => l.cat === "back_hair");
  const front = layers.find((l) => l.cat === "front_hair");
  const key = on && back && front ? `${back.src}|${front.src}` : null;
  const [done, setDone] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!key || !back || !front) return;
    let alive = true;
    void tintTo(back.src, front.src).then((url) => { if (alive) setDone({ key, url }); });
    return () => { alive = false; };
  }, [key, back, front]);
  if (!key || !back || done?.key !== key || !done.url) return layers;
  return layers.map((l) => (l === back ? { ...l, src: done.url as string } : l));
}

export function AvatarStack({ layers: base, scale = 2, label, fluid = false, matchHair = true }: { layers: Layer[]; scale?: number; label?: string; fluid?: boolean; matchHair?: boolean }) {
  const layers = useHairMatched(base, matchHair);
  return (
    <div role="img" aria-label={label ?? "アバター"} className="relative shrink-0" style={fluid ? { width: "100%", height: "100%" } : { width: CANVAS_W * scale, height: CANVAS_H * scale }}>
      {layers.map((l, i) => (
        <img key={l.src.slice(0, 60) + i} src={l.src} alt="" draggable={false} className="pointer-events-none absolute select-none"
          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
          style={{
            ...(fluid ? { left: `${(l.x / CANVAS_W) * 100}%`, top: `${(l.y / CANVAS_H) * 100}%`, width: `${(l.w / CANVAS_W) * 100}%`, height: `${(l.h / CANVAS_H) * 100}%` } : { left: l.x * scale, top: l.y * scale, width: l.w * scale, height: l.h * scale }),
            transform: l.rot ? `rotate(${l.rot}deg)` : undefined, objectFit: l.fit ? "contain" : "fill", imageRendering: "pixelated",
          }} />
      ))}
    </div>
  );
}

export const GACHA_LINKS = [
  { href: "/gacha/dress", label: "着せ替え" },
  { href: "/gacha/dex", label: "図鑑" },
  { href: "/gacha/album", label: "アルバム" },
  { href: "/gacha/exchange", label: "交換" },
] as const;
