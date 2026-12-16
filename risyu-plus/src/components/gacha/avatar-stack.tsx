/* eslint-disable @next/next/no-img-element */
// アバター：同じ大きさ（64×96）のパーツ画像を、下から順に重ねるだけ。パーツは透過PNGなので、差し替えは画像を置き換えるだけで済む。
export function AvatarStack({ layers, scale = 2, label }: { layers: string[]; scale?: number; label?: string }) {
  return (
    <div role="img" aria-label={label ?? "アバター"} className="relative shrink-0" style={{ width: 64 * scale, height: 96 * scale }}>
      {layers.map((src, i) => (
        <img key={src + i} src={src} alt="" draggable={false} className="pointer-events-none absolute inset-0 select-none"
          style={{ width: 64 * scale, height: 96 * scale, imageRendering: "pixelated" }} />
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
