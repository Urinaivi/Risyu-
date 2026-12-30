"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AvatarStack } from "@/components/gacha/avatar-stack";
import { useAvatars } from "@/components/gacha/avatar-data";
import { canPeek } from "@/lib/gacha/behavior";

/**
 * ほかの画面（家計簿・カレンダーなど）で、ときどき画面の端から自分のアバターがちょこっとのぞく。
 * 連続ログインでのぞく動きが解放されている人だけ。ホームとガチャの部屋にはアバターがいるので出さない。
 * さわれない（pointer-events なし）・ボタンをじゃましない・非表示のタブでは出さない。
 */
export function PeekAvatar() {
  const path = usePathname();
  const here = path === "/" || path.startsWith("/gacha");
  const { data, load } = useAvatars();
  const [side, setSide] = useState<"l" | "r" | null>(null);
  const [key, setKey] = useState(0);
  const me = data?.avatars.find((a) => a.isMe);
  const ok = !!me && canPeek(me.motion ?? 0);

  useEffect(() => { if (here) return; const t = setTimeout(() => void load(), 15000); return () => clearTimeout(t); }, [here, load]);
  useEffect(() => {
    if (here || !ok) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let alive = true; let t: ReturnType<typeof setTimeout>; let off: ReturnType<typeof setTimeout>;
    const next = (ms: number) => { t = setTimeout(() => {
      if (!alive) return;
      if (!document.hidden) { setSide(Math.random() < 0.5 ? "l" : "r"); setKey((k) => k + 1); off = setTimeout(() => setSide(null), 4200); }
      next(30000 + Math.random() * 150000);
    }, ms); };
    next(8000 + Math.random() * 20000);
    return () => { alive = false; clearTimeout(t); clearTimeout(off); setSide(null); };
  }, [here, ok]);

  if (here || !ok || !side || !me) return null;
  return (
    <div key={key} aria-hidden className={`peek-av pointer-events-none fixed bottom-24 z-30 ${side === "l" ? "peek-l left-0" : "peek-r right-0"}`}>
      <div style={{ transform: side === "l" ? "scaleX(-1)" : undefined }}>
        <AvatarStack layers={me.layers} scale={0.8} label="" />
      </div>
    </div>
  );
}
