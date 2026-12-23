/* eslint-disable @next/next/no-img-element */
"use client";
import { useEffect, useRef, useState } from "react";
import { Button, ErrorText, Modal } from "@/components/ui";

export type CropRect = { x: number; y: number; w: number; h: number };

/** 絵を切り取る画面：指やマウスで、残したい四角をドラッグして決める。切り取った絵は PNG（透過のまま）で返す */
export function CropModal({ src, open, onClose, onDone }: {
  src: string; open: boolean; onClose: () => void;
  onDone: (png: string, rect: CropRect, orig: { w: number; h: number }) => Promise<string | null>;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [rect, setRect] = useState<CropRect | null>(null);   // 元の絵のピクセルで持つ
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const im = new Image();
    im.onload = () => { if (alive) { setImg(im); setRect(null); setError(null); } };
    im.onerror = () => { if (alive) setError("絵を読み込めませんでした"); };
    im.src = src;
    return () => { alive = false; };
  }, [open, src]);

  const nw = img?.naturalWidth ?? 1, nh = img?.naturalHeight ?? 1;
  // 画面に出す大きさ（小さい絵は大きく、ドットがはっきり見えるように）
  const zoom = Math.max(1, Math.min(6, Math.floor(300 / Math.max(nw, nh)) || 1));
  const dw = nw * zoom, dh = nh * zoom;

  const pos = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(nw, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * nw))), y: Math.min(nh, Math.max(0, Math.round(((e.clientY - r.top) / r.height) * nh))) };
  };
  const down = (e: React.PointerEvent) => { box.current?.setPointerCapture(e.pointerId); start.current = pos(e); setRect(null); };
  const move = (e: React.PointerEvent) => {
    const s = start.current; if (!s) return;
    const p = pos(e);
    setRect({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => { start.current = null; };

  async function apply() {
    if (!img || !rect || rect.w < 1 || rect.h < 1) { setError("残したい範囲を、絵の上でドラッグして選んでください"); return; }
    setBusy(true); setError(null);
    const c = document.createElement("canvas"); c.width = rect.w; c.height = rect.h;
    const g = c.getContext("2d");
    if (!g) { setBusy(false); setError("切り取れませんでした"); return; }
    g.imageSmoothingEnabled = false;
    g.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const err = await onDone(c.toDataURL("image/png").split(",")[1], rect, { w: nw, h: nh });
    setBusy(false);
    if (err) setError(err); else onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title="絵を切り取る">
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted">残したい部分を、絵の上でドラッグして囲んでください。囲んだ外側が切り取られます。</p>
        <ErrorText message={error} />
        {img && (
          <div className="overflow-auto rounded-xl border border-border bg-accent-soft p-2">
            <div ref={box} className="relative mx-auto touch-none select-none" style={{ width: dw, height: dh, maxWidth: "100%", aspectRatio: `${nw} / ${nh}`, backgroundImage: "linear-gradient(45deg,#0001 25%,transparent 25%,transparent 75%,#0001 75%),linear-gradient(45deg,#0001 25%,transparent 25%,transparent 75%,#0001 75%)", backgroundSize: "16px 16px", backgroundPosition: "0 0,8px 8px" }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <img src={src} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ imageRendering: "pixelated" }} />
              {rect && rect.w > 0 && rect.h > 0 && (
                <div className="pointer-events-none absolute border-2 border-dashed border-primary" style={{ left: `${(rect.x / nw) * 100}%`, top: `${(rect.y / nh) * 100}%`, width: `${(rect.w / nw) * 100}%`, height: `${(rect.h / nh) * 100}%`, boxShadow: "0 0 0 9999px rgba(255,255,255,.55)" }} />
              )}
            </div>
          </div>
        )}
        <p className="text-xs text-muted">{img ? `元の大きさ ${nw}×${nh}` : "読み込み中…"}{rect && rect.w > 0 ? `　→　切り取ったあと ${rect.w}×${rect.h}` : ""}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>やめる</Button>
          <Button type="button" busy={busy} disabled={!rect || rect.w < 1 || rect.h < 1} onClick={apply}>この範囲で切り取る</Button>
        </div>
      </div>
    </Modal>
  );
}
