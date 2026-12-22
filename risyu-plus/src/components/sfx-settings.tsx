"use client";
import { useState } from "react";
import { playSfx, setSfxEnabled, sfxEnabled } from "@/lib/sfx";

export function SfxSettings() {
  const [on, setOn] = useState(() => sfxEnabled());
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>効果音を鳴らす（この端末だけの設定です）</span>
        <input type="checkbox" role="switch" className="h-6 w-6" checked={on} onChange={(e) => { setOn(e.target.checked); setSfxEnabled(e.target.checked); if (e.target.checked) playSfx("ok"); }} />
      </label>
      <p className="text-xs text-muted">iPhoneのマナーモード中は、鳴らないことがあります。</p>
    </div>
  );
}
