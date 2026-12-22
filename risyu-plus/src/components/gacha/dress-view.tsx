"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Button, ErrorText, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import {
  CATEGORY_LABEL, DRESS_TABS, equippedIds, isEquipped, layerList, toggleItem, type Equipment, type PartLite,
} from "@/lib/gacha/avatar";
import type { Category, Rarity } from "@/lib/gacha/engine";
import { AvatarStack } from "./avatar-stack";

type Part = PartLite & { name: string; rarity: Rarity; count?: number };
type Outfit = { id: string; name: string; equipment: Equipment };
type Dress = { draft: { items: string[]; base: string[] } | null; avatarName: string | null; equipment: Equipment; defaultEquipment: Equipment; owned: Part[]; outfits: Outfit[] };
const CATS = DRESS_TABS;
const RC: Record<Rarity, string> = { N: "text-muted", R: "text-sky-600", SR: "text-fuchsia-600", SSR: "text-amber-600", SECRET: "text-violet-600" };

function Inner() {
  const router = useRouter();
  const tryId = useSearchParams().get("try");
  const [data, setData] = useState<Dress | null>(null);
  const [tryPart, setTryPart] = useState<Part | null>(null);
  const [eq, setEq] = useState<Equipment | null>(null);   // 一時の状態。保存するまで本番のアバターは変わらない
  const [undo, setUndo] = useState<Equipment[]>([]);
  const [cat, setCat] = useState<Category>("top");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outfitsOpen, setOutfitsOpen] = useState(false);
  const [outfitName, setOutfitName] = useState("");
  const [leave, setLeave] = useState<string | null>(null);
  const hasDraft = useRef(false);   // サーバーに下書きがあるか

  useEffect(() => {
    let alive = true;
    (async () => {
      const r = await callApi<Dress>("GET", "/api/gacha/dress");
      if (!alive) return;
      if (!r.ok) { setErr(r.message); return; }
      let start = r.data.equipment;
      let tp: Part | null = null;
      if (tryId) {
        const dex = await callApi<{ parts: Part[] }>("GET", "/api/gacha/dex");
        tp = (dex.ok ? dex.data.parts.find((p) => p.id === tryId) : null) ?? null;
        if (tp && !isEquipped(start, tp.id)) start = toggleItem(start, tp, (id) => (r.data.owned.find((o) => o.id === id) ?? (id === tp!.id ? tp! : undefined))).eq;
        if (tp) setCat(tp.category);
      }
      let restored = false;
      if (!tp) {
        const dr = r.data.draft;
        const ownedIds = new Set(r.data.owned.map((p) => p.id));
        if (dr && JSON.stringify(dr.base) === JSON.stringify(r.data.equipment.items) && dr.items.every((id) => ownedIds.has(id)) && JSON.stringify(dr.items) !== JSON.stringify(dr.base)) { start = { items: dr.items }; restored = true; hasDraft.current = true; }
        else if (dr) void callApi("DELETE", "/api/gacha/dress-draft");
      }
      if (!alive) return;
      if (restored) setMsg("前回の着替えの途中を復元しました（保存はまだです）");
      setTryPart(tp); setData(r.data); setEq(start); setName(r.data.avatarName ?? "");
    })();
    return () => { alive = false; };
  }, [tryId]);

  const parts = useMemo(() => {
    const m = new Map<string, Part>();
    for (const p of data?.owned ?? []) m.set(p.id, p);
    if (tryPart && !m.has(tryPart.id)) m.set(tryPart.id, tryPart);
    return m;
  }, [data, tryPart]);
  const owned = useMemo(() => new Set((data?.owned ?? []).map((p) => p.id)), [data]);

  const savedEq = data?.equipment;
  const dirty = !!eq && !!savedEq && JSON.stringify(eq) !== JSON.stringify(savedEq);
  const nameDirty = !!data && name.trim() !== (data.avatarName ?? "");
  const unowned = eq ? equippedIds(eq).filter((id) => !owned.has(id)) : [];
  const guard = dirty || nameDirty;

  // 着替えの途中を下書きとして残す（保存したら・元に戻したら消える）
  useEffect(() => {
    if (!eq || !savedEq || tryId) return;
    const same = JSON.stringify(eq.items) === JSON.stringify(savedEq.items);
    if (same && !hasDraft.current) return;
    const t = setTimeout(() => {
      if (same) { hasDraft.current = false; void callApi("DELETE", "/api/gacha/dress-draft"); }
      else { hasDraft.current = true; void callApi("PUT", "/api/gacha/dress-draft", { items: eq.items, base: savedEq.items }); }
    }, 800);
    return () => clearTimeout(t);
  }, [eq, savedEq, tryId]);

  // 保存しないまま画面を離れそうなとき、確認を出す（アプリ内のリンク・更新・閉じる）
  useEffect(() => {
    if (!guard) return;
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin || u.pathname === location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      setLeave(u.pathname + u.search);
    };
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener("click", click, true);
    window.addEventListener("beforeunload", unload);
    return () => { document.removeEventListener("click", click, true); window.removeEventListener("beforeunload", unload); };
  }, [guard]);

  if (!data || !eq) return err ? <ErrorText message={err} /> : <p className="py-10 text-center text-sm text-muted">読み込み中…</p>;

  const apply = (next: Equipment) => { setUndo((u) => [...u.slice(-49), eq]); setEq(next); };
  const pick = (p: Part) => { const r = toggleItem(eq, p, (id) => parts.get(id)); setMsg(r.error ?? null); if (!r.error) apply(r.eq); };
  async function save(): Promise<boolean> {
    if (!eq || unowned.length > 0) return false;
    setBusy(true); setErr(null);
    const r = await callApi<{ equipment: Equipment; avatarName: string | null }>("PUT", "/api/gacha/avatar", { equipment: eq, name: name.trim() || null });
    setBusy(false);
    if (!r.ok) { setErr(r.message); return false; }
    setData((d) => d && { ...d, equipment: r.data.equipment, avatarName: r.data.avatarName }); setUndo([]); setMsg("保存しました ✨");
    return true;
  }
  async function saveOutfit() {
    setErr(null);
    const r = await callApi<{ outfit: Outfit }>("POST", "/api/gacha/outfits", { name: outfitName, equipment: eq });
    if (!r.ok) { setErr(r.message); return; }
    setData((d) => d && { ...d, outfits: [...d.outfits, r.data.outfit] }); setOutfitName("");
  }
  async function reload() { const r = await callApi<Dress>("GET", "/api/gacha/dress"); if (r.ok) setData((d) => d && { ...d, outfits: r.data.outfits }); }
  const wear = (o: Outfit) => {
    if (equippedIds(o.equipment).some((id) => !owned.has(id))) { setErr("持っていないパーツを含むので、着られません"); return; }
    setErr(null); apply(o.equipment); setOutfitsOpen(false);
  };
  async function move(i: number, d: -1 | 1) {
    const ids = data!.outfits.map((o) => o.id); const j = i + d; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const r = await callApi("POST", "/api/gacha/outfits/reorder", { ids }); if (r.ok) void reload(); else setErr(r.message);
  }

  const list = [...parts.values()].filter((p) => p.category === cat).sort((a, b) => a.rarity.localeCompare(b.rarity) || a.name.localeCompare(b.name, "ja"));
  const layers = layerList(eq, (id) => parts.get(id));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Link href="/gacha" className="text-sm text-accent-strong underline">← ガチャへ</Link>
        <Button variant="ghost" onClick={() => setOutfitsOpen(true)}>コーデ</Button>
      </div>
      <div className="flex flex-col items-center gap-2 rounded-[2rem] border border-border p-4" style={{ background: "linear-gradient(#fff7fa 0%, #ffe3ec 70%, #f6c9d8 70%, #f6c9d8 100%)" }}>
        <AvatarStack layers={layers} scale={3} label="いまのアバター（保存前の状態）" />
      </div>
      <input className={inputClass} value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="アバターの名前（12文字まで）" aria-label="アバターの名前" />
      <div className="grid grid-cols-3 gap-2">
        <Button onClick={() => save()} busy={busy} disabled={(!dirty && !nameDirty) || unowned.length > 0}>保存</Button>
        <Button variant="ghost" disabled={undo.length === 0} onClick={() => { setEq(undo[undo.length - 1]); setUndo(undo.slice(0, -1)); }}>戻す</Button>
        <Button variant="ghost" onClick={() => apply({ items: [] })}>全部はずす</Button>
      </div>
      <Button variant="ghost" disabled={!dirty} onClick={() => { setUndo((u) => [...u.slice(-49), eq]); setEq(data.equipment); setMsg(null); }}>保存した着せ替えに戻す</Button>
      {unowned.length > 0 && <p role="status" className="rounded-2xl bg-accent-soft p-2 text-center text-sm">試着中のパーツは持っていないので、保存できません。外すか、ガチャで集めてね</p>}
      <ErrorText message={err} />
      {msg && <p role="status" className="text-center text-sm text-accent-strong">{msg}</p>}
      <div className="flex gap-1 overflow-x-auto pb-1">
        {CATS.map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-bold ${c === cat ? "bg-accent text-white" : "bg-accent-soft"}`}>{CATEGORY_LABEL[c]}</button>
        ))}
      </div>
      {cat === "acc" && <p className="text-xs text-muted">アクセサリー {eq.items.filter((id) => parts.get(id)?.category === "acc").length}/6</p>}
      {list.length === 0 && <p className="py-6 text-center text-sm text-muted">このカテゴリのパーツは、まだありません。ガチャで集めよう！</p>}
      <div className="grid grid-cols-4 gap-2">
        {list.map((p) => (
          <button key={p.id} type="button" aria-pressed={isEquipped(eq, p.id)} onClick={() => pick(p)}
            className={`flex flex-col items-center rounded-2xl border-2 bg-surface p-1 ${isEquipped(eq, p.id) ? "border-accent ring-2 ring-accent" : "border-border"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.imagePath && <img src={p.imagePath} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} style={{ imageRendering: "pixelated", width: 56, height: 56, objectFit: "contain" }} />}
            {isEquipped(eq, p.id) && <span className="text-[10px] font-bold text-accent-strong">着用中</span>}
            <span className={`text-[10px] font-bold ${RC[p.rarity]}`}>{p.rarity}</span>
            <span className="w-full truncate text-center text-[10px]">{p.name}</span>
            {!owned.has(p.id) && <span className="text-[10px] text-muted">試着中</span>}
          </button>
        ))}
      </div>

      <Modal open={outfitsOpen} onClose={() => setOutfitsOpen(false)} title={`コーデ（${data.outfits.length}）`}>
        <div className="mb-3 flex gap-2">
          <input className={inputClass} value={outfitName} maxLength={20} onChange={(e) => setOutfitName(e.target.value)} placeholder="いまの着こなしに名前をつける" aria-label="コーデの名前" />
          <Button onClick={saveOutfit} disabled={!outfitName.trim() || unowned.length > 0 || data.outfits.some((o) => o.name === outfitName.trim())}>保存</Button>
        </div>
        {data.outfits.length === 0 && <p className="py-3 text-center text-sm text-muted">保存したコーデはまだありません</p>}
        <ul className="flex flex-col gap-2">
          {data.outfits.map((o, i) => (
            <li key={o.id} className="flex items-center gap-1 rounded-2xl border border-border p-2">
              <button type="button" className="min-h-11 min-w-0 flex-1 truncate text-left text-sm font-bold" onClick={() => { if (window.confirm(`「${o.name}」を呼び出しますか？（いまの着こなしは保存されません）`)) wear(o); }}>{o.name}</button>
              <button type="button" aria-label="上へ" disabled={i === 0} onClick={() => move(i, -1)} className="min-h-11 min-w-8 shrink-0">▲</button>
              <button type="button" aria-label="下へ" disabled={i === data.outfits.length - 1} onClick={() => move(i, 1)} className="min-h-11 min-w-8 shrink-0">▼</button>
              <button type="button" aria-label={`「${o.name}」を削除`} className="min-h-9 shrink-0 rounded-full border border-border px-2.5 text-xs font-bold text-danger"
                onClick={async () => { if (!window.confirm(`「${o.name}」を削除しますか？`)) return; const r = await callApi("DELETE", `/api/gacha/outfits/${o.id}`); if (r.ok) void reload(); else setErr(r.message); }}>削除</button>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal open={leave !== null} onClose={() => setLeave(null)} title="保存していません">
        <p className="mb-4 text-sm">着せ替えの変更が、まだ保存されていません。</p>
        <div className="flex flex-col gap-2">
          <Button busy={busy} disabled={unowned.length > 0} onClick={async () => { if (await save()) { const to = leave!; setLeave(null); router.push(to); } else setLeave(null); }}>保存して退出</Button>
          <Button variant="ghost" onClick={() => { const to = leave!; setEq(data.equipment); setName(data.avatarName ?? ""); setLeave(null); setTimeout(() => router.push(to), 0); }}>保存せずに退出</Button>
          <Button variant="ghost" onClick={() => setLeave(null)}>キャンセルして戻る</Button>
        </div>
      </Modal>
    </div>
  );
}
export function DressView() { return <Suspense fallback={null}><Inner /></Suspense>; }
