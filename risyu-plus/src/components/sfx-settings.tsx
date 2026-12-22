"use client";
import { useState } from "react";
import { SFX_LIST, TAP_STYLES, playSfx, setSfxEnabled, setTapStyle, sfxEnabled, tapStyle, type TapStyle } from "@/lib/sfx";

export function SfxSettings() {
  const [on, setOn] = useState(() => sfxEnabled());
  const [tap, setTap] = useState<TapStyle>(() => tapStyle());
  return (
    <div className="flex flex-col gap-4 text-sm">
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>効果音を鳴らす（この端末だけの設定です）</span>
        <input type="checkbox" role="switch" className="h-6 w-6" checked={on} onChange={(e) => { setOn(e.target.checked); setSfxEnabled(e.target.checked); if (e.target.checked) playSfx("ok"); }} />
      </label>
      <div role="group" aria-label="ボタンの音">
        <p className="mb-2 font-bold">ボタンを押したときの音</p>
        <div className="flex flex-wrap gap-2">
          {TAP_STYLES.map((t) => (
            <button key={t.key} type="button" aria-pressed={tap === t.key}
              onClick={() => { setTap(t.key); setTapStyle(t.key); if (t.sfx) playSfx(t.sfx); }}
              className={`min-h-11 rounded-full border px-4 font-bold ${tap === t.key ? "border-primary bg-primary text-primary-text" : "border-border bg-surface"}`}>{t.label}</button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 font-bold">音を聞いてみる</p>
        <div className="flex flex-wrap gap-2">
          {SFX_LIST.map((s) => <button key={s.key} type="button" onClick={() => playSfx(s.key)} className="min-h-11 rounded-full border border-border bg-surface px-3">{s.label}</button>)}
        </div>
      </div>
      <p className="text-xs text-muted">iPhoneのマナーモード中は、鳴らないことがあります。</p>
    </div>
  );
}
