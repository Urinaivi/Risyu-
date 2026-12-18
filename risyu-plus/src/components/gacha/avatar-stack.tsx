/* eslint-disable @next/next/no-img-element */
import { CANVAS_H, CANVAS_W, type Layer } from "@/lib/gacha/avatar";

// アバター：143×146 のキャンバスに、下から順にパーツを重ねる。位置・大きさ・角度は管理者が決めた値（ユーザーは動かせない）。
// 画像が読み込めなかったパーツだけ消えて、ほかは表示される。
export function AvatarStack({ layers, scale = 2, label, fluid = false }: { layers: Layer[]; scale?: number; label?: string; fluid?: boolean }) {
  return (
    <div role="img" aria-label={label ?? "アバター"} className="relative shrink-0" style={fluid ? { width: "100%", height: "100%" } : { width: CANVAS_W * scale, height: CANVAS_H * scale }}>
      {layers.map((l, i) => (
        <img key={l.src + i} src={l.src} alt="" draggable={false} className="pointer-events-none absolute select-none"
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
