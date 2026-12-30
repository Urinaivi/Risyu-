/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CANVAS_H, CANVAS_W, CATEGORY_LABEL, DRESS_TABS, FACE_CATS, applyFace, layerList, toggleItem, type PartLite, type Placement } from "@/lib/gacha/avatar";
import { AvatarStack } from "./avatar-stack";
import { CropModal, type CropRect } from "./crop-modal";
import { MOTION_STEPS, type MotionDays } from "@/lib/gacha/behavior";
import { RARITIES, ratesTotal, type Category, type Rarity, type Rates } from "@/lib/gacha/engine";

type Theme = { id: string; name: string; description: string | null; kind: "event" | "permanent"; imagePath: string | null; startsAt: string; endsAt: string | null; sortOrder: number; published: boolean };
type Part = { id: string; themeId: string; name: string; description: string | null; category: Category; rarity: Rarity; imagePath: string | null; inPool: boolean; auraSolo?: boolean; placement: Placement | null; owned: number };
type Settings = { loginBase: number; loginStep: number; questReward: number; questAllBonus: number; salePrices: Record<Rarity, number> };
type Ev = { id: string; name: string; onDate: string; days: number; tickets: number; recurring: boolean; targetUser: string | null; enabled: boolean };
type QuestDef = { id: string; label: string; kind: string; reward: number | null; enabled: boolean };
type Expr = { key: string; label: string; face: Partial<Record<"eyes" | "brow" | "cheek" | "mouth", string | null>> };
type Overview = { defaultItems: string[]; expressions: Expr[]; themes: Theme[]; parts: Part[]; rates: Rates; settings: Settings; events: Ev[]; quests: QuestDef[]; questKinds: { kind: string; label: string }[]; users: { id: string; nickname: string }[] };
const TABS = ["テーマ", "パーツ", "アバター", "確率", "ボーナス", "クエスト", "イベント", "ゲーム"] as const;

const toLocal = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(" ", "T").slice(0, 16) : "");
const toIso = (local: string) => (local ? `${local}:00+09:00` : null);
const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))));

function readBase64(file: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("read")); r.readAsDataURL(file); });
}
/** テーマの画像は、端末で小さくしてから（長辺720px・JPEG）送る */
async function shrinkJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("img")); i.src = url; });
    const k = Math.min(1, 1200 / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.7, 0.55]) { const u = c.toDataURL("image/jpeg", q); if (u.length < 330_000) return u.split(",")[1]; }
    throw new Error("big");
  } finally { URL.revokeObjectURL(url); }
}

type Size = { w: number; h: number };
/** 絵の「1ドットの大きさ」を調べる。同じ色が横にも縦にも並ぶ長さの、最大公約数（ぴったり整った絵だけ見つかる。見つからなければ1） */
function detectDot(img: ImageData): number {
  const { width: w, height: h, data } = img;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const same = (i: number, j: number) => data[i] === data[j] && data[i + 1] === data[j + 1] && data[i + 2] === data[j + 2] && data[i + 3] === data[j + 3];
  let g = 0;
  for (let y = 0; y < h && g !== 1; y++) {
    let run = 1;
    for (let x = 1; x <= w; x++) {
      if (x < w && same((y * w + x) * 4, (y * w + x - 1) * 4)) { run++; continue; }
      g = gcd(g, run); run = 1;
      if (g === 1) break;
    }
  }
  for (let x = 0; x < w && g !== 1; x++) {
    let run = 1;
    for (let y = 1; y <= h; y++) {
      if (y < h && same((y * w + x) * 4, ((y - 1) * w + x) * 4)) { run++; continue; }
      g = gcd(g, run); run = 1;
      if (g === 1) break;
    }
  }
  return g > 1 && w % g === 0 && h % g === 0 ? g : 1;
}

/** 絵のドットの細かさを、ベースボディ（1ドット＝1px）にそろえる（PNGのみ。GIFはそのまま送る）。
 *  1ドットが何pxかを自動で見つけて、くっきり縮小する。見つからない絵は、大きすぎるときだけなめらかに縮小する */
async function fitToBody(f: File): Promise<{ data: string; mime: "image/png" | "image/gif"; size: Size; dot: number }> {
  const url = URL.createObjectURL(f);
  try {
    const im = await new Promise<HTMLImageElement>((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = url; });
    const size = { w: im.naturalWidth, h: im.naturalHeight };
    if (f.type === "image/gif") return { data: await readBase64(f), mime: "image/gif", size, dot: 1 };
    const src = document.createElement("canvas"); src.width = size.w; src.height = size.h;
    const sg = src.getContext("2d", { willReadFrequently: true })!; sg.drawImage(im, 0, 0);
    const dot = size.w * size.h <= 16_000_000 ? detectDot(sg.getImageData(0, 0, size.w, size.h)) : 1;
    if (dot > 1) {
      const w = size.w / dot, h = size.h / dot;
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d")!; g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, w, h);
      return { data: c.toDataURL("image/png").split(",")[1], mime: "image/png", size: { w, h }, dot };
    }
    const k = Math.min(1, CANVAS_W / size.w, CANVAS_H / size.h);
    if (k >= 1) return { data: await readBase64(f), mime: "image/png", size, dot: 1 };
    const w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d")!; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, w, h);
    return { data: c.toDataURL("image/png").split(",")[1], mime: "image/png", size: { w, h }, dot: 1 };
  } finally { URL.revokeObjectURL(url); }
}

function ImageField({ kind, value, onChange, onCropped }: { kind: "part" | "theme"; value: string | null; onChange: (p: string | null, size?: Size) => void; onCropped?: (p: string, rect: CropRect, orig: Size) => void }) {
  const [cropping, setCropping] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // 選んだ元の絵（縮小する前）。切り取りは、これを使うので荒くならない。保存済みの絵を開き直したときは、保存されている絵を使う
  const [orig, setOrig] = useState<{ url: string; path: string } | null>(null);
  const origRef = useRef<string | null>(null);
  const keepOrig = (url: string | null, path: string | null) => { if (origRef.current) URL.revokeObjectURL(origRef.current); origRef.current = url; setOrig(url && path ? { url, path } : null); };
  useEffect(() => () => { if (origRef.current) URL.revokeObjectURL(origRef.current); }, []);
  async function pick(f: File | undefined) {
    if (!f) return;
    setErr(null); setBusy(true);
    try {
      let size: Size | undefined;
      let mime: "image/jpeg" | "image/png" | "image/gif" = "image/jpeg";
      let data: string;
      if (kind === "theme") data = await shrinkJpeg(f);
      else { if (f.type !== "image/png" && f.type !== "image/gif") { setErr("PNGかGIFを選んでください"); setBusy(false); return; } const r = await fitToBody(f); data = r.data; mime = r.mime; size = r.size; if (r.dot > 1) setNote(`絵のドットを自動で整えました（1ドット ${r.dot}px → 1px。${r.size.w}×${r.size.h}）`); else setNote(null); }
      const r = await callApi<{ path: string }>("POST", "/api/gacha/admin/images", { mime, kind, data });
      if (r.ok) { onChange(r.data.path, size); keepOrig(kind === "part" && mime === "image/png" ? URL.createObjectURL(f) : null, r.data.path); } else setErr(r.message);
    } catch { setErr("画像を読み込めませんでした"); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" width={kind === "part" ? 48 : 96} style={{ imageRendering: kind === "part" ? "pixelated" : "auto", maxHeight: 96, objectFit: "contain" }} className="rounded-xl border border-border bg-accent-soft" /> : <span className="text-xs text-muted">画像なし</span>}
        <label className="btn rounded-full bg-accent-soft px-3 py-2 text-xs font-bold">{busy ? "送信中…" : "画像を選ぶ"}
          <input type="file" accept={kind === "part" ? "image/png,image/gif" : "image/*"} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {value && kind === "part" && onCropped && <button type="button" className="btn rounded-full bg-accent-soft px-3 py-2 text-xs font-bold" onClick={() => setCropping(true)}>✂ 切り取る</button>}
        {value && <button type="button" className="text-xs underline" onClick={() => onChange(null)}>外す</button>}
      </div>
      {kind === "part" && <p className="text-xs text-muted">透過PNG／GIF（1.5MBまで）。絵のドットの細かさは、ベースボディ（1ドット＝1px）に自動でそろえます。大きい絵は、{CANVAS_W}×{CANVAS_H} に収まるように縮小します（GIFは縮小しません）</p>}
      {note && <p role="status" className="text-xs font-bold text-accent-strong">{note}</p>}
      <ErrorText message={err} />
      {value && kind === "part" && onCropped && (
        <CropModal src={orig && orig.path === value ? orig.url : value} open={cropping} onClose={() => setCropping(false)} onDone={async (png, rect, o) => {
          // 切り取った絵も、元の大きさのまま持っておき、保存用にだけ、ドットの細かさをそろえる
          const bin = atob(png), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          const blob = new Blob([u8], { type: "image/png" });
          try {
            const r0 = await fitToBody(new File([blob], "crop.png", { type: "image/png" }));
            const r = await callApi<{ path: string }>("POST", "/api/gacha/admin/images", { mime: "image/png", kind, data: r0.data });
            if (!r.ok) return r.message;
            keepOrig(URL.createObjectURL(blob), r.data.path);
            onCropped(r.data.path, rect, o);
            return null;
          } catch { return "切り取れませんでした"; }
        }} />
      )}
    </div>
  );
}

const EDIT_ID = "__editing__";

/** パーツの編集画面：ベースボディに重ねて、ドラッグで位置を決める。ほかのアイテムを試着して、組み合わせも見られる */
function PartStage({ edit, parts, defaultItems, onChange }: { edit: { id?: string; category: Category; imagePath: string | null; placement: Placement | null; auraSolo?: boolean }; parts: Part[]; defaultItems: string[]; onChange: (p: Placement | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; ox: number; oy: number; k: number } | null>(null);
  const [tryItems, setTryItems] = useState<string[]>(() => defaultItems.filter((id) => id !== edit.id));
  const [tab, setTab] = useState<Category>(edit.category);
  const [note, setNote] = useState<string | null>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null); // 基準点は絵の中心に固定
  useEffect(() => {
    if (!edit.imagePath) return;
    const im = new Image();
    im.onload = () => { setAnchor(null); setNat({ w: im.naturalWidth || CANVAS_W, h: im.naturalHeight || CANVAS_H }); };
    im.src = edit.imagePath;
  }, [edit.imagePath]);
  const nw = nat?.w ?? CANVAS_W, nh = nat?.h ?? CANVAS_H;
  const fit = Math.min(CANVAS_W / nw, CANVAS_H / nh);
  const p: Placement = edit.placement ?? { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, rot: 0 };
  const ax = anchor?.x ?? nw / 2, ay = anchor?.y ?? nh / 2;
  const sx = p.w / nw, sy = p.h / nh;
  const ptX = p.x + ax * sx, ptY = p.y + ay * sy; // 基準点（青い点）のキャンバス上の位置
  const rd = (v: number) => Math.round(v * 100) / 100;
  const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const setScale = (nsx: number, nsy: number) => {
    const w = Math.max(1, Math.round(nw * clampN(nsx, 0.05, 6))), h = Math.max(1, Math.round(nh * clampN(nsy, 0.05, 6)));
    onChange({ ...p, w, h, x: Math.round(ptX - ax * (w / nw)), y: Math.round(ptY - ay * (h / nh)) });
  };
  const setPt = (X: number, Y: number) => onChange({ ...p, x: Math.round(X - ax * sx), y: Math.round(Y - ay * sy) });
  const set = (patch: Partial<Placement>) => onChange({ ...p, ...patch });
  const me: PartLite = { id: EDIT_ID, category: edit.category, imagePath: edit.imagePath, placement: edit.placement, solo: edit.auraSolo, name: "編集中" };
  const byId = new Map<string, PartLite>(parts.filter((x) => x.id !== edit.id).map((x) => [x.id, x as PartLite]));
  const get = (id: string) => (id === EDIT_ID ? me : byId.get(id));
  // 編集中のパーツを着けた状態（同じカテゴリの試着は入れ替わる）
  const worn = toggleItem({ items: tryItems.filter((id) => get(id)) }, me, get).eq;
  const layers = layerList(worn, get);
  const toggleTry = (x: Part) => {
    setNote(null);
    if (tryItems.includes(x.id)) { setTryItems(tryItems.filter((id) => id !== x.id)); return; }
    const r = toggleItem({ items: tryItems }, x as PartLite, get);
    if (r.error) { setNote(r.error); return; }
    setTryItems(r.eq.items);
  };
  function down(e: React.PointerEvent<HTMLDivElement>) {
    if (!edit.imagePath || !box.current) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, ox: p.x, oy: p.y, k: CANVAS_W / box.current.getBoundingClientRect().width };
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current; if (!d) return;
    onChange({ ...p, x: Math.round(d.ox + (e.clientX - d.px) * d.k), y: Math.round(d.oy + (e.clientY - d.py) * d.k) });
  }
  const up = () => { drag.current = null; };
  const ctl = (label: string, v: number, lo: number, hi: number, step: number, on: (n: number) => void) => (
    <label key={label} className="flex min-w-0 flex-col gap-1 text-xs">
      <span className="flex items-center justify-between gap-2"><span className="min-w-0 flex-1">{label}</span>
        <input type="number" inputMode="decimal" step={step} className={`${inputClass} !w-20 !px-2 text-right text-sm`} value={v} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) on(clampN(n, lo, hi)); }} /></span>
      <input type="range" min={lo} max={hi} step={step} value={clampN(v, lo, hi)} onChange={(e) => on(Number(e.target.value))} className="w-full accent-accent" disabled={!edit.imagePath} />
    </label>
  );
  const nudge = (dx: number, dy: number) => set({ x: p.x + dx, y: p.y + dy });
  const btn = "min-h-11 min-w-11 rounded-xl border border-border bg-surface text-lg font-bold";
  const list = parts.filter((x) => x.category === tab && x.id !== edit.id && x.imagePath);
  return (
    <div className="flex flex-col gap-3">
      {edit.imagePath && <p className="text-center text-xs font-bold">調整後（ドラッグで移動）</p>}
      <div ref={box} className="relative mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl border border-border" style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, background: "linear-gradient(var(--surface), var(--accent-soft))", touchAction: "none" }}>
        <AvatarStack layers={layers} scale={300 / CANVAS_W} label="試着プレビュー" fluid matchHair={false} />
        {edit.imagePath && (
          <div role="slider" aria-label="パーツの位置（ドラッグで動かす）" aria-valuenow={p.x} tabIndex={0}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onKeyDown={(e) => { const m: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }; if (m[e.key]) { e.preventDefault(); nudge(...m[e.key]); } }}
            className="absolute cursor-grab touch-none border-2 border-dashed border-accent-strong/70 active:cursor-grabbing"
            style={{ left: `${(p.x / CANVAS_W) * 100}%`, top: `${(p.y / CANVAS_H) * 100}%`, width: `${(p.w / CANVAS_W) * 100}%`, height: `${(p.h / CANVAS_H) * 100}%`, transform: p.rot ? `rotate(${p.rot}deg)` : undefined, transformOrigin: `${(ax / nw) * 100}% ${(ay / nh) * 100}%` }}>
            <span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow" style={{ left: `${(ax / nw) * 100}%`, top: `${(ay / nh) * 100}%` }} />
          </div>
        )}
      </div>
      <p className="text-center text-xs text-muted">{!edit.imagePath ? "先に絵を選んでください" : edit.placement ? "点線の枠をドラッグして位置を合わせます" : "位置は未設定（キャンバス全体）。枠をドラッグすると位置が決まります"}</p>
      <div className="flex flex-col gap-2">
        {ctl("大きさ（縦横の比率は変わりません）", rd((sx + sy) / 2), 0.05, 4, 0.01, (v) => setScale(v, v))}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {ctl("X移動（px）", Math.round(ptX), -60, CANVAS_W + 60, 1, (v) => setPt(v, ptY))}
          {ctl("Y移動（px）", Math.round(ptY), -60, CANVAS_H + 60, 1, (v) => setPt(ptX, v))}
          {ctl("角度（度）", p.rot, -180, 180, 1, (v) => set({ rot: v }))}
        </div>
        {edit.imagePath && (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) && (
          <div role="status" className="flex flex-col gap-1 rounded-xl bg-accent-soft p-2 text-xs">
            <p>ドットの大きさが、ほかのパーツとちがいます（横 ×{rd(sx)}・縦 ×{rd(sy)}）。1ドット＝1pxにそろえるのがおすすめです。</p>
            <button type="button" className="min-h-10 rounded-xl border border-border bg-surface font-bold" onClick={() => setScale(1, 1)}>ドットの大きさをそろえる（×1）</button>
          </div>
        )}
        <p className="text-xs text-muted">青い点は拡大縮小と回転の中心です（絵の中心）。X移動・Y移動は、青い点がキャンバスのどこに来るかを表します（左上が0,0／キャンバスは{CANVAS_W}×{CANVAS_H}）。倍率を変えても青い点は動きません。</p>
      </div>
      <div className="flex items-center gap-2">
        <div className="grid grid-cols-4 gap-1">
          <button type="button" className={btn} aria-label="左へ" onClick={() => nudge(-1, 0)}>←</button>
          <button type="button" className={btn} aria-label="上へ" onClick={() => nudge(0, -1)}>↑</button>
          <button type="button" className={btn} aria-label="下へ" onClick={() => nudge(0, 1)}>↓</button>
          <button type="button" className={btn} aria-label="右へ" onClick={() => nudge(1, 0)}>→</button>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-1">
          <button type="button" className="min-h-11 rounded-xl border border-border text-xs font-bold" onClick={() => { const w = Math.round(nw * fit), h = Math.round(nh * fit); onChange({ x: Math.round((CANVAS_W - w) / 2), y: Math.round((CANVAS_H - h) / 2), w, h, rot: 0 }); }}>全体に合わせる</button>
          <button type="button" className="min-h-11 rounded-xl border border-border text-xs font-bold" onClick={() => onChange(null)}>位置を決めない</button>
        </div>
      </div>

      <details className="rounded-2xl border border-border p-2">
        <summary className="min-h-11 cursor-pointer text-sm font-bold leading-[2.75rem]">試着（ほかのアイテムと組み合わせる）</summary>
        <div className="mb-2 flex flex-wrap gap-1">
          <button type="button" className="min-h-9 rounded-full border border-border px-3 text-xs font-bold" onClick={() => { setTryItems(defaultItems.filter((id) => id !== edit.id)); setNote(null); }}>初期装備にする</button>
          <button type="button" className="min-h-9 rounded-full border border-border px-3 text-xs font-bold" onClick={() => { setTryItems([]); setNote(null); }}>ぜんぶ外す</button>
        </div>
        <div role="tablist" className="mb-2 flex gap-1 overflow-x-auto pb-1">
          {DRESS_TABS.map((c) => <button key={c} role="tab" aria-selected={tab === c} type="button" onClick={() => setTab(c)} className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${tab === c ? "bg-accent text-white" : "bg-accent-soft"}`}>{CATEGORY_LABEL[c]}</button>)}
        </div>
        {note && <p role="alert" className="mb-1 text-xs text-danger">{note}</p>}
        {list.length === 0 ? <p className="py-2 text-center text-xs text-muted">このカテゴリには、試着できるパーツがありません</p> : (
          <div className="grid max-h-56 grid-cols-4 gap-1 overflow-y-auto">
            {list.map((x) => (
              <button key={x.id} type="button" aria-pressed={tryItems.includes(x.id)} onClick={() => toggleTry(x)}
                className={`flex flex-col items-center rounded-xl border-2 p-1 text-[10px] ${tryItems.includes(x.id) ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}>
                <img src={x.imagePath ?? ""} alt="" style={{ imageRendering: "pixelated", width: 44, height: 44, objectFit: "contain" }} />
                <span className="w-full truncate text-center">{x.name}</span>
              </button>
            ))}
          </div>
        )}
      </details>
    </div>
  );
}

export function AdminView() {
  const [d, setD] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("テーマ");
  const load = useCallback(() => { callApi<Overview>("GET", "/api/gacha/admin/overview").then((r) => { if (r.ok) setD(r.data); else setErr(r.message); }); }, []);
  useEffect(() => { load(); }, [load]);
  if (!d) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;
  return (
    <div className="flex flex-col gap-3">
      <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
      <div role="tablist" className="flex gap-1 overflow-x-auto pb-1">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${tab === t ? "bg-accent text-white" : "bg-accent-soft"}`}>{t}</button>)}
      </div>
      {tab === "テーマ" && <Themes d={d} reload={load} />}
      {tab === "パーツ" && <Parts d={d} reload={load} />}
      {tab === "アバター" && <AvatarTab d={d} reload={load} />}
      {tab === "確率" && <RatesTab d={d} reload={load} />}
      {tab === "ボーナス" && <BonusTab d={d} reload={load} part="bonus" />}
      {tab === "クエスト" && <BonusTab d={d} reload={load} part="quest" />}
      {tab === "イベント" && <Events d={d} reload={load} />}
      {tab === "ゲーム" && <GameTab />}
    </div>
  );
}

type TabProps = { d: Overview; reload: () => void };

function Themes({ d, reload }: TabProps) {
  const [edit, setEdit] = useState<Partial<Theme> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    if (!edit) return;
    setErr(null);
    const body = { name: edit.name ?? "", description: edit.description || null, kind: edit.kind ?? "event", imagePath: edit.imagePath ?? null, startsAt: edit.startsAt, endsAt: edit.kind === "permanent" ? null : edit.endsAt ?? null, sortOrder: edit.sortOrder ?? 0, published: edit.published ?? false };
    const r = edit.id ? await callApi("PATCH", `/api/gacha/admin/themes/${edit.id}`, body) : await callApi("POST", "/api/gacha/admin/themes", body);
    if (!r.ok) { setErr(r.message); return; }
    setEdit(null); reload();
  }
  return (
    <>
      <Button onClick={() => setEdit({ kind: "event", startsAt: new Date().toISOString(), published: false, sortOrder: (d.themes.at(-1)?.sortOrder ?? 0) + 1 })}>＋ テーマを追加</Button>
      <ErrorText message={err} />
      {d.themes.map((t) => (
        <Card key={t.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-bold">{t.name}</p><p className="text-xs text-muted">{t.kind === "event" ? "イベント" : "常設"}・{t.published ? "公開中" : "非公開"}・表示順 {t.sortOrder}</p>
              <p className="text-xs text-muted">{toLocal(t.startsAt).replace("T", " ")} 〜 {t.endsAt ? toLocal(t.endsAt).replace("T", " ") : "ずっと"}</p></div>
            {t.imagePath && <img src={t.imagePath} alt="" width={56} className="rounded-xl" />}
          </div>
          <div className="mt-2 flex gap-2">
            <Button variant="ghost" onClick={() => setEdit(t)}>編集</Button>
            <ConfirmButton label="削除" message={`「${t.name}」を削除しますか？（引かれたことがあるテーマは削除できません）`} confirmLabel="削除する" onConfirm={async () => { const r = await callApi("DELETE", `/api/gacha/admin/themes/${t.id}`); if (r.ok) reload(); else setErr(r.message); }} />
          </div>
        </Card>
      ))}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? "テーマを編集" : "テーマを追加"}>
        {edit && (
          <div className="flex flex-col gap-3">
            <Field label="テーマ名"><input className={inputClass} maxLength={40} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="説明（任意）"><input className={inputClass} maxLength={200} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="種類"><select className={inputClass} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Theme["kind"] })}><option value="event">イベント</option><option value="permanent">常設</option></select></Field>
            <Field label="開始日時"><input type="datetime-local" className={inputClass} value={toLocal(edit.startsAt ?? null)} onChange={(e) => setEdit({ ...edit, startsAt: toIso(e.target.value) ?? undefined })} /></Field>
            {edit.kind === "event" && <Field label="終了日時" hint="イベントは、終了日時を入れてください"><input type="datetime-local" className={inputClass} value={toLocal(edit.endsAt ?? null)} onChange={(e) => setEdit({ ...edit, endsAt: toIso(e.target.value) })} /></Field>}
            <Field label="表示順（小さいほど上）"><input inputMode="numeric" className={inputClass} value={String(edit.sortOrder ?? 0)} onChange={(e) => setEdit({ ...edit, sortOrder: Number.isFinite(num(e.target.value)) ? num(e.target.value) : 0 })} /></Field>
            <Field label="メイン画像"><ImageField kind="theme" value={edit.imagePath ?? null} onChange={(p) => setEdit({ ...edit, imagePath: p })} /></Field>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.published ?? false} onChange={(e) => setEdit({ ...edit, published: e.target.checked })} />公開する</label>
            <ErrorText message={err} />
            <Button onClick={save} disabled={!(edit.name ?? "").trim() || !edit.startsAt || (edit.kind === "event" && !edit.endsAt)}>保存</Button>
          </div>
        )}
      </Modal>
    </>
  );
}

/** このテーマの、レアリティ別・カテゴリ別のパーツ数と割合 */
function ThemeBreakdown({ list }: { list: Part[] }) {
  const total = list.length;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);
  const rows = (items: { key: string; label: string; n: number }[]) => (
    <ul className="flex flex-col gap-1">
      {items.map((r) => (
        <li key={r.key} className="grid grid-cols-[5.5rem_1fr_6rem] items-center gap-2 text-xs">
          <span className="truncate font-bold">{r.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-accent-soft"><span className="block h-full rounded-full bg-accent" style={{ width: `${pct(r.n)}%` }} /></span>
          <span className="text-right tabular-nums">{r.n}個・{pct(r.n)}%</span>
        </li>
      ))}
    </ul>
  );
  const byRarity = RARITIES.map((r) => ({ key: r, label: r, n: list.filter((p) => p.rarity === r).length }));
  const byCat = DRESS_TABS.map((c) => ({ key: c, label: CATEGORY_LABEL[c], n: list.filter((p) => p.category === c).length })).filter((r) => r.n > 0);
  return (
    <details className="rounded-2xl border border-border bg-surface p-3" open>
      <summary className="cursor-pointer text-sm font-bold">このテーマの内訳（全{total}個）</summary>
      {total === 0 ? <p className="mt-2 text-xs text-muted">まだパーツがありません</p> : (
        <div className="mt-2 flex flex-col gap-3">
          <div><p className="mb-1 text-xs text-muted">レア度ごと</p>{rows(byRarity)}</div>
          <div><p className="mb-1 text-xs text-muted">カテゴリごと</p>{rows(byCat)}</div>
        </div>
      )}
    </details>
  );
}

function Parts({ d, reload, starter = false }: TabProps & { starter?: boolean }) {
  const [themeSel, setThemeRaw] = useState(() => {
    const saved = typeof document === "undefined" ? "" : (document.cookie.match(/(?:^|; )gacha_admin_theme=([^;]*)/)?.[1] ?? "");
    return d.themes.some((t) => t.id === decodeURIComponent(saved)) ? decodeURIComponent(saved) : d.themes[0]?.id ?? "";
  });
  const setTheme = (id: string) => { setThemeRaw(id); document.cookie = `gacha_admin_theme=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax`; };
  const theme = starter ? "starter" : themeSel;
  const [edit, setEdit] = useState<Partial<Part> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = d.parts.filter((p) => p.themeId === theme);
  async function save() {
    if (!edit) return;
    setErr(null);
    const body = { themeId: theme, name: edit.name ?? "", description: edit.description || null, category: edit.category ?? "acc", rarity: edit.rarity ?? "N", imagePath: edit.imagePath ?? null, inPool: edit.inPool ?? true, auraSolo: edit.auraSolo ?? false, placement: edit.placement ?? null };
    const r = edit.id ? await callApi("PATCH", `/api/gacha/admin/parts/${edit.id}`, body) : await callApi("POST", "/api/gacha/admin/parts", body);
    if (!r.ok) { setErr(r.message); return; }
    setEdit(null); reload();
  }
  return (
    <>
      {!starter && (d.themes.length === 0 ? <p className="text-sm text-muted">先にテーマを作ってください</p> : <select className={inputClass} aria-label="テーマ" value={theme} onChange={(e) => setTheme(e.target.value)}>{d.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>)}
      {(starter || d.themes.length > 0) && <Button onClick={() => setEdit({ category: starter ? "eyes" : "acc", rarity: "N", inPool: !starter, placement: null })}>＋ {starter ? "初期パーツ" : "パーツ"}を追加</Button>}
      <ErrorText message={err} />
      {!starter && theme && <ThemeBreakdown list={list} />}
      {!starter && <p className="text-xs text-muted">SECRETは、テーマごとに専用のパーツとして、レアリティ「SECRET」で登録します。</p>}
      <ul className="flex flex-col gap-2">
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2">
            {p.imagePath ? <img src={p.imagePath} alt="" style={{ imageRendering: "pixelated", width: 48, height: 48, objectFit: "contain" }} /> : <span className="h-12 w-12 rounded bg-accent-soft" />}
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{p.name}</p><p className="text-xs text-muted">{starter ? CATEGORY_LABEL[p.category] : `${p.rarity}・${CATEGORY_LABEL[p.category]}・${p.inPool ? "排出する" : "排出しない"}・所持${p.owned}`}{d.defaultItems.includes(p.id) ? "・初期装備" : ""}</p></div>
            {starter && <button type="button" aria-pressed={d.defaultItems.includes(p.id)} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-bold ${d.defaultItems.includes(p.id) ? "border-accent bg-accent text-white" : "border-border bg-surface"}`} onClick={async () => {
              const get = (id: string) => d.parts.find((x) => x.id === id);
              const r = toggleItem({ items: d.defaultItems }, p, get);
              if (r.error) { setErr(r.error); return; }
              setErr(null);
              const res = await callApi("PUT", "/api/gacha/admin/defaults", { items: r.eq.items });
              if (res.ok) reload(); else setErr(res.message);
            }}>初期装備</button>}
            <button type="button" className="btn btn-sm shrink-0 rounded-full border border-border bg-surface px-4 py-2 text-sm font-bold" onClick={() => setEdit(p)}>編集</button>
          </li>
        ))}
        {list.length === 0 && <li className="py-4 text-center text-sm text-muted">パーツがありません</li>}
      </ul>
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? "パーツを編集" : "パーツを追加"}>
        {edit && (
          <div className="flex flex-col gap-3">
            <Field label="パーツ名"><input className={inputClass} maxLength={40} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="カテゴリ"><select className={inputClass} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as Category })}>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              {!starter && <Field label="レアリティ"><select className={inputClass} value={edit.rarity} onChange={(e) => setEdit({ ...edit, rarity: e.target.value as Rarity })}>{RARITIES.map((r) => <option key={r}>{r}</option>)}</select></Field>}
            </div>
            <Field label="絵"><ImageField kind="part" value={edit.imagePath ?? null} onChange={(p, size) => setEdit({ ...edit, imagePath: p, ...(size ? { placement: size.w >= CANVAS_W && size.h >= CANVAS_H ? null : { x: 0, y: 0, w: size.w, h: size.h, rot: 0 } } : {}) })}
              onCropped={(p, rect, orig) => {
                // 切り取っても、残った部分が同じ場所に見えるように、位置と大きさを合わせる
                const pl = edit.placement ?? { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, rot: 0 };
                const sx = pl.w / orig.w, sy = pl.h / orig.h;
                setEdit({ ...edit, imagePath: p, placement: { x: Math.round(pl.x + rect.x * sx), y: Math.round(pl.y + rect.y * sy), w: Math.max(1, Math.round(rect.w * sx)), h: Math.max(1, Math.round(rect.h * sy)), rot: pl.rot } });
              }} /></Field>
            <Field label="位置・大きさ・角度（枠をドラッグして合わせる）"><PartStage edit={{ id: edit.id, category: edit.category ?? "acc", imagePath: edit.imagePath ?? null, placement: edit.placement ?? null, auraSolo: edit.auraSolo }} parts={d.parts} defaultItems={d.defaultItems} onChange={(pl) => setEdit({ ...edit, placement: pl })} /></Field>
            {edit.category === "aura" && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.auraSolo ?? false} onChange={(e) => setEdit({ ...edit, auraSolo: e.target.checked })} />単独のオーラ（着ると、ほかのオーラは外れる）</label>}
            {theme !== "starter" && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.inPool ?? true} onChange={(e) => setEdit({ ...edit, inPool: e.target.checked })} />ガチャで排出する</label>}
            <ErrorText message={err} />
            <Button onClick={save} disabled={!(edit.name ?? "").trim()}>保存</Button>
            {edit.id && <ConfirmButton label="このパーツを削除" message={theme === "starter" ? "削除しますか？（初期装備・着せ替え・コーデ・表情からも外れます）" : "削除しますか？（持っている人・引かれた記録があるパーツは削除できません）"} confirmLabel="削除する" onConfirm={async () => { const r = await callApi("DELETE", `/api/gacha/admin/parts/${edit.id}`); if (r.ok) { setEdit(null); reload(); } else setErr(r.message); }} />}
          </div>
        )}
      </Modal>
    </>
  );
}

type Slot = "normal" | "guaranteed" | "pity";
function RatesTab({ d, reload }: TabProps) {
  const [rates, setRates] = useState<Record<Slot, Record<Rarity, string>>>({
    normal: Object.fromEntries(RARITIES.map((r) => [r, String(d.rates.normal[r])])) as Record<Rarity, string>,
    guaranteed: Object.fromEntries(RARITIES.map((r) => [r, String(d.rates.guaranteed[r])])) as Record<Rarity, string>,
    pity: Object.fromEntries(RARITIES.map((r) => [r, String(d.rates.pity[r])])) as Record<Rarity, string>,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const parsed = (slot: Slot) => Object.fromEntries(RARITIES.map((r) => [r, num(rates[slot][r])])) as Record<Rarity, number>;
  const total = (slot: Slot) => ratesTotal(parsed(slot));
  const ok = (slot: Slot) => RARITIES.every((r) => Number.isFinite(parsed(slot)[r]) && parsed(slot)[r] >= 0) && Math.abs(total(slot) - 100) < 1e-6;
  async function save() {
    setErr(null); setMsg(null);
    const r = await callApi("PUT", "/api/gacha/admin/rates", { normal: parsed("normal"), guaranteed: parsed("guaranteed"), pity: parsed("pity") });
    if (r.ok) { setMsg("保存しました"); reload(); } else setErr(r.message);
  }
  return (
    <>
      <p className="text-xs text-muted">ユーザーの画面には確率を出していません。公開前に、確率の表示が必要かを確認してください。</p>
      {(["normal", "guaranteed", "pity"] as const).map((slot) => (
        <Card key={slot} title={slot === "normal" ? "通常の1回ぶん（％）" : slot === "guaranteed" ? "10連の最後の1枠（R以上確定・％）" : "天井（100回目。SSR以上確定・％）"}>
          <div className="grid grid-cols-5 gap-2">
            {RARITIES.map((r) => (
              <label key={r} className="flex flex-col items-center gap-1 text-xs font-bold">{r}
                <input inputMode="decimal" className={`${inputClass} text-center`} value={rates[slot][r]} onChange={(e) => setRates({ ...rates, [slot]: { ...rates[slot], [r]: e.target.value } })} />
              </label>
            ))}
          </div>
          <p className={`mt-2 text-sm ${ok(slot) ? "text-muted" : "font-bold text-red-600"}`}>合計 {Number.isFinite(total(slot)) ? Math.round(total(slot) * 1e4) / 1e4 : "—"}％{ok(slot) ? "" : "（100％にしてください）"}</p>
        </Card>
      ))}
      <ErrorText message={err} />
      {msg && <p role="status" className="text-sm text-accent-strong">{msg}</p>}
      <Button onClick={save} disabled={!ok("normal") || !ok("guaranteed") || !ok("pity")}>保存</Button>
    </>
  );
}

type MgCfg = { maxPlays: number; winBonus: number; games: Record<"catch" | "memory" | "timing", { perTicket: number; maxTickets: number }> };
const MG_NAMES = { catch: "⭐ ほしキャッチ", memory: "🧠 おぼえてタップ", timing: "🎯 ぴったりストップ" } as const;
/** ミニゲームのチケット（点数いくつで1枚か・1回の最大枚数・1日の回数・勝ちボーナス） */
export function GameTab() {
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<{ config: MgCfg }>("GET", "/api/gacha/admin/minigame").then((r) => {
      if (!alive) return;
      if (!r.ok) { setErr(r.message); return; }
      const c = r.data.config;
      setF({ maxPlays: String(c.maxPlays), winBonus: String(c.winBonus), ...Object.fromEntries((["catch", "memory", "timing"] as const).flatMap((k) => [[`${k}P`, String(c.games[k].perTicket)], [`${k}M`, String(c.games[k].maxTickets)]])) });
    });
    return () => { alive = false; };
  }, []);
  if (!f) return <><ErrorText message={err} />{!err && <p className="py-6 text-center text-sm text-muted">読み込み中…</p>}</>;
  async function save() {
    setErr(null); setMsg(null);
    const n = (k: string) => Number(f![k]);
    const games = Object.fromEntries((["catch", "memory", "timing"] as const).map((k) => [k, { perTicket: n(`${k}P`), maxTickets: n(`${k}M`) }]));
    const body = { maxPlays: n("maxPlays"), winBonus: n("winBonus"), games };
    if (![body.maxPlays, body.winBonus, ...Object.values(games).flatMap((g) => [g.perTicket, g.maxTickets])].every(Number.isInteger)) { setErr("数字（整数）を入力してください"); return; }
    const r = await callApi("PUT", "/api/gacha/admin/minigame", body);
    if (r.ok) setMsg("保存しました"); else setErr(r.message);
  }
  const inp = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><input inputMode="numeric" className={inputClass} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <>
      <Card title="ミニゲーム全体">
        <div className="flex flex-col gap-3">
          {inp("maxPlays", "1日に遊べる回数（ゲームごと）")}
          {inp("winBonus", "勝ちボーナスの枚数", "その日の合計点が高かった人に、翌日以降つきます（引き分けはふたりとも）。0で、なし")}
        </div>
      </Card>
      {(["catch", "memory", "timing"] as const).map((k) => (
        <Card key={k} title={MG_NAMES[k]}>
          <div className="grid grid-cols-2 gap-3">
            {inp(`${k}P`, "チケット1枚ぶんの点数", "この点数ごとに1枚")}
            {inp(`${k}M`, "1回の最大枚数")}
          </div>
        </Card>
      ))}
      {msg && <p role="status" className="text-sm font-bold text-accent-strong">{msg}</p>}
      <ErrorText message={err} />
      <Button onClick={save}>保存</Button>
    </>
  );
}

function BonusTab({ d, reload, part }: TabProps & { part: "bonus" | "quest" }) {
  const s = d.settings;
  const [f, setF] = useState({ loginBase: String(s.loginBase), loginStep: String(s.loginStep), questReward: String(s.questReward), questAllBonus: String(s.questAllBonus) });
  const [sp, setSp] = useState<Record<Rarity, string>>(Object.fromEntries(RARITIES.map((r) => [r, String(s.salePrices[r])])) as Record<Rarity, string>);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null); setMsg(null);
    const body = { loginBase: num(f.loginBase), loginStep: num(f.loginStep), questReward: num(f.questReward), questAllBonus: num(f.questAllBonus), salePrices: Object.fromEntries(RARITIES.map((r) => [r, num(sp[r])])) };
    if (Object.values(body).some((v) => typeof v === "number" && !Number.isInteger(v)) || Object.values(body.salePrices).some((v) => !Number.isInteger(v))) { setErr("数字を入力してください"); return; }
    const r = await callApi("PUT", "/api/gacha/admin/settings", body);
    if (r.ok) { setMsg("保存しました"); reload(); } else setErr(r.message);
  }
  const row = (label: string, k: keyof typeof f, hint?: string) => (
    <Field label={label} hint={hint}><input inputMode="numeric" className={inputClass} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );
  return (
    <>
      {part === "bonus" && <>
      <Card title="ログインボーナス（チケット）">
        <div className="flex flex-col gap-3">
          {row("基本の枚数", "loginBase")}
          {row("連続1日ごとに増える枚数", "loginStep", "ログインし続ける限り、ずっと増えます（1日目は基本の枚数）")}
        </div>
      </Card>
      </>}
      {part === "quest" && <>
      <Card title="デイリークエスト（枚数）">
        <div className="flex flex-col gap-3">{row("1つ達成ごとの枚数", "questReward", "クエストごとの枚数を空にしたときに使います")}{row("全部達成のボーナス", "questAllBonus")}</div>
      </Card>
      </>}
      {part === "bonus" && <Card title="アイテム売却の価格（1個あたりのチケット）">
        <div className="grid grid-cols-5 gap-2">
          {RARITIES.map((r) => (
            <label key={r} className="flex flex-col text-xs font-bold">{r}
              <input inputMode="numeric" className={inputClass} value={sp[r]} onChange={(e) => setSp({ ...sp, [r]: e.target.value })} />
            </label>
          ))}
        </div>
      </Card>}
      {part === "quest" && <QuestList d={d} reload={reload} />}
      <ErrorText message={err} />
      {msg && <p role="status" className="text-sm text-accent-strong">{msg}</p>}
      <Button onClick={save}>保存</Button>
    </>
  );
}

/** クエストの一覧：ここから、毎日3個がランダムに選ばれる（有効なものだけ）。今日すでに選ばれた分は、直しても変わらない */
function QuestList({ d, reload }: TabProps) {
  const [rows, setRows] = useState(d.quests.map((q) => ({ ...q, rewardText: q.reward === null ? "" : String(q.reward) })));
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = (q: { label: string; kind: string; rewardText: string; enabled: boolean }) => ({ label: q.label, kind: q.kind, reward: q.rewardText.trim() === "" ? null : num(q.rewardText), enabled: q.enabled });
  async function save(i: number) {
    const q = rows[i]; setErr(null); setMsg(null);
    if (!q.label.trim()) { setErr("クエストの内容を入力してください"); return; }
    if (q.rewardText.trim() !== "" && !Number.isInteger(num(q.rewardText))) { setErr("枚数は数字で入力してください"); return; }
    setBusy(true);
    const r = await callApi("PATCH", `/api/gacha/admin/quests/${q.id}`, body(q));
    setBusy(false);
    if (r.ok) { setMsg("保存しました（今日すでに選ばれた分は、明日から変わります）"); reload(); } else setErr(r.message);
  }
  async function remove(i: number) {
    setErr(null); setMsg(null); setBusy(true);
    const r = await callApi("DELETE", `/api/gacha/admin/quests/${rows[i].id}`, undefined);
    setBusy(false);
    if (r.ok) { setRows(rows.filter((_, j) => j !== i)); reload(); } else setErr(r.message);
  }
  async function add() {
    setErr(null); setMsg(null); setBusy(true);
    const r = await callApi<{ id: string }>("POST", "/api/gacha/admin/quests", { label: "新しいクエスト", kind: d.questKinds[0].kind, reward: null, enabled: false });
    setBusy(false);
    if (r.ok) { reload(); setRows([...rows, { id: r.data.id, label: "新しいクエスト", kind: d.questKinds[0].kind, reward: null, enabled: false, rewardText: "" }]); } else setErr(r.message);
  }
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Card title="クエストの一覧（毎日3個がランダムに選ばれます）">
      <p className="mb-2 text-xs text-muted">「有効」になっているものから、毎日3個が選ばれます（二人とも同じ内容）。条件は、アプリが自動で確かめられるものから選びます。</p>
      <ul className="flex flex-col gap-3">
        {rows.map((q, i) => (
          <li key={q.id} className="flex flex-col gap-2 rounded-2xl border border-border p-3">
            <input aria-label="クエストの内容" className={inputClass} maxLength={60} value={q.label} onChange={(e) => set(i, { label: e.target.value })} />
            <select aria-label="達成の条件" className={inputClass} value={q.kind} onChange={(e) => set(i, { kind: e.target.value })}>
              {d.questKinds.map((k) => <option key={k.kind} value={k.kind}>条件：{k.label}</option>)}
            </select>
            <div className="flex items-center gap-2">
              <input inputMode="numeric" aria-label="このクエストの枚数" placeholder="枚数（空なら共通）" className={inputClass} value={q.rewardText} onChange={(e) => set(i, { rewardText: e.target.value })} />
              <label className="flex shrink-0 items-center gap-1 text-sm"><input type="checkbox" checked={q.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} />有効</label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" busy={busy} onClick={() => save(i)}>保存</Button>
              <ConfirmButton label="削除" message="このクエストを一覧から消します。" confirmLabel="本当に削除" onConfirm={() => remove(i)} />
            </div>
          </li>
        ))}
      </ul>
      <ErrorText message={err} />
      {msg && <p role="status" className="mt-2 text-sm text-accent-strong">{msg}</p>}
      <button type="button" className="mt-2 text-sm underline" onClick={add}>＋ クエストを足す</button>
    </Card>
  );
}

function Events({ d, reload }: TabProps) {
  const [edit, setEdit] = useState<Partial<Ev> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    if (!edit) return;
    setErr(null);
    const body = { name: edit.name ?? "", onDate: edit.onDate ?? "", days: edit.days ?? 1, tickets: edit.tickets ?? 0, recurring: edit.recurring ?? false, targetUser: edit.targetUser ?? null, enabled: edit.enabled ?? true };
    const r = edit.id ? await callApi("PATCH", `/api/gacha/admin/events/${edit.id}`, body) : await callApi("POST", "/api/gacha/admin/events", body);
    if (!r.ok) { setErr(r.message); return; }
    setEdit(null); reload();
  }
  const who = (id: string | null) => (id ? d.users.find((u) => u.id === id)?.nickname ?? "?" : "二人とも");
  return (
    <>
      <p className="text-xs text-muted">クリスマスなどのイベント、9/28の記念日、誕生日のプレゼントです（チケットだけ。限定パーツはありません）。誕生日は、対象を本人だけにしてください。</p>
      <Button onClick={() => setEdit({ days: 1, recurring: true, enabled: true, onDate: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }) })}>＋ プレゼントを追加</Button>
      <ErrorText message={err} />
      {d.events.map((e) => (
        <Card key={e.id}>
          <p className="font-bold">{e.name}{e.enabled ? "" : "（お休み中）"}</p>
          <p className="text-xs text-muted">{e.onDate.slice(e.recurring ? 5 : 0).replace(/-/g, "/")}から{e.days}日間・{e.recurring ? "毎年" : "1回だけ"}・{who(e.targetUser)}・{e.tickets}チケット</p>
          <div className="mt-2 flex gap-2">
            <Button variant="ghost" onClick={() => setEdit(e)}>編集</Button>
            <ConfirmButton label="削除" message={`「${e.name}」を削除しますか？`} confirmLabel="削除する" onConfirm={async () => { const r = await callApi("DELETE", `/api/gacha/admin/events/${e.id}`); if (r.ok) reload(); else setErr(r.message); }} />
          </div>
        </Card>
      ))}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? "プレゼントを編集" : "プレゼントを追加"}>
        {edit && (
          <div className="flex flex-col gap-3">
            <Field label="名前"><input className={inputClass} maxLength={30} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="開始日" hint="毎年くりかえすときは、月と日だけが使われます"><input type="date" className={inputClass} value={edit.onDate ?? ""} onChange={(e) => setEdit({ ...edit, onDate: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="受け取れる日数"><input inputMode="numeric" className={inputClass} value={String(edit.days ?? 1)} onChange={(e) => setEdit({ ...edit, days: num(e.target.value) })} /></Field>
              <Field label="チケット"><input inputMode="numeric" className={inputClass} value={edit.tickets === undefined ? "" : String(edit.tickets)} onChange={(e) => setEdit({ ...edit, tickets: num(e.target.value) })} /></Field>
            </div>
            <Field label="対象"><select className={inputClass} value={edit.targetUser ?? ""} onChange={(e) => setEdit({ ...edit, targetUser: e.target.value || null })}><option value="">二人とも</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.nickname}だけ</option>)}</select></Field>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.recurring ?? false} onChange={(e) => setEdit({ ...edit, recurring: e.target.checked })} />毎年くりかえす</label>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.enabled ?? true} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} />有効にする</label>
            <ErrorText message={err} />
            <Button onClick={save} disabled={!(edit.name ?? "").trim() || !edit.onDate || !Number.isInteger(edit.tickets) || (edit.tickets ?? 0) < 1 || !Number.isInteger(edit.days)}>保存</Button>
          </div>
        )}
      </Modal>
    </>
  );
}

/** アバター管理：初期パーツ・初期装備・表情セット */
function AvatarTab({ d, reload }: TabProps) {
  return (
    <>
      <Card title="初期パーツ">
        <p className="mb-2 text-xs text-muted">みんなが最初から持っているパーツです。「初期装備」を押したパーツが、まだ着せ替えを保存していない人の見た目になります（同じカテゴリは1つだけ）。保存済みの人の見た目は変わりません。初期パーツは、使われていても削除できます（初期装備・着せ替え・コーデ・表情からも外れます）。</p>
        <div className="flex flex-col gap-3"><Parts d={d} reload={reload} starter /></div>
      </Card>
      <MotionCard />
      <ExpressionsCard d={d} reload={reload} />
    </>
  );
}

/** 連続ログイン何日で、アバターのどの動きが使えるようになるか */
function MotionCard() {
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void callApi<{ days: MotionDays }>("GET", "/api/gacha/admin/motion").then((r) => {
      if (!alive) return;
      if (r.ok) setF(Object.fromEntries(MOTION_STEPS.map((m) => [m.key, String(r.data.days[m.key])]))); else setErr(r.message);
    });
    return () => { alive = false; };
  }, []);
  async function save() {
    if (!f) return;
    setErr(null); setMsg(null);
    const body = Object.fromEntries(MOTION_STEPS.map((m) => [m.key, Number(f[m.key])]));
    if (!Object.values(body).every(Number.isInteger)) { setErr("数字（整数）を入力してください"); return; }
    const r = await callApi("PUT", "/api/gacha/admin/motion", body);
    if (r.ok) setMsg("保存しました"); else setErr(r.message);
  }
  return (
    <Card title="連続ログインで増える動き">
      <p className="mb-2 text-xs text-muted">連続ログインが何日になったら、その動きをするようになるかを決めます。上から順に、だんだん大きい日数にしてください。（画面には、日数や条件は出しません。連続ログインが途切れると、0日からやり直しです）</p>
      <ErrorText message={err} />
      {f ? (
        <div className="flex flex-col gap-2">
          {MOTION_STEPS.map((m) => (
            <label key={m.key} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 flex-1">{m.label}</span>
              <span className="flex shrink-0 items-center gap-1"><input inputMode="numeric" className={`${inputClass} w-20 text-center`} value={f[m.key]} onChange={(e) => setF({ ...f, [m.key]: e.target.value })} aria-label={`${m.label}の日数`} />日〜</span>
            </label>
          ))}
          {msg && <p role="status" className="text-sm font-bold text-accent-strong">{msg}</p>}
          <Button onClick={save}>保存</Button>
        </div>
      ) : !err && <p className="text-sm text-muted">読み込み中…</p>}
    </Card>
  );
}

const FACE_LABEL: Record<(typeof FACE_CATS)[number], string> = { eyes: "目", brow: "眉毛", cheek: "ほっぺ", mouth: "口" };
function ExpressionsCard({ d, reload }: TabProps) {
  const [rows, setRows] = useState<Record<string, Expr["face"]>>(Object.fromEntries(d.expressions.map((e) => [e.key, e.face])));
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const get = (id: string) => d.parts.find((p) => p.id === id);
  const base = { items: d.defaultItems };
  async function save(e: Expr) {
    setErr(null); setMsg(null);
    const f = rows[e.key] ?? {};
    const r = await callApi("PUT", `/api/gacha/admin/expressions/${e.key}`, { eyes: f.eyes ?? null, brow: f.brow ?? null, cheek: f.cheek ?? null, mouth: f.mouth ?? null });
    if (r.ok) { setMsg(`「${e.label}」を保存しました`); reload(); } else setErr(r.message);
  }
  return (
    <Card title="表情セット">
      <p className="mb-3 text-xs text-muted">目・眉毛・ほっぺ・口のパーツを選びます。「設定しない」の所は、アバターがいま着けているものがそのまま出ます。ホームでは、なでると「にこっ」、手を振る・踊ると「楽しい」、連続ログインが途切れている間は「かなしい」、何回もつつくと「おこる」→「すねる」になります。</p>
      <div className="flex flex-col gap-4">
        {d.expressions.map((e) => {
          const f = rows[e.key] ?? {};
          const layers = layerList(applyFace(base, f, get), get);
          return (
            <div key={e.key} className="rounded-2xl border border-border p-3">
              <p className="mb-2 text-sm font-bold">{e.label}</p>
              <div className="flex flex-col gap-3">
                <div className="mx-auto shrink-0 overflow-hidden rounded-2xl bg-accent-soft"><AvatarStack layers={layers} scale={1} label={`${e.label}の表情`} /></div>
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
                  {FACE_CATS.map((c) => (
                    <label key={c} className="flex items-center gap-2 text-xs">
                      <span className="w-14 shrink-0 font-bold">{FACE_LABEL[c]}</span>
                      <select className={`${inputClass} min-w-0 flex-1`} value={f[c] ?? ""} onChange={(ev) => setRows({ ...rows, [e.key]: { ...f, [c]: ev.target.value || null } })}>
                        <option value="">設定しない（いま着けているもの）</option>
                        {d.parts.filter((p) => p.category === c).map((p) => <option key={p.id} value={p.id}>{p.themeId === "starter" ? "初期：" : ""}{p.name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
              <Button className="mt-2" onClick={() => save(e)}>「{e.label}」を保存</Button>
            </div>
          );
        })}
      </div>
      <ErrorText message={err} />
      {msg && <p role="status" className="mt-2 text-sm text-accent-strong">{msg}</p>}
    </Card>
  );
}
