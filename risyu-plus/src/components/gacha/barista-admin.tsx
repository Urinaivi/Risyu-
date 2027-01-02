"use client";
import { ItemIcon } from "./barista-ui";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATEGORY_LABEL, CUSTOM_CATEGORIES, TASTE_KEYS, TASTE_LABEL, type Category, type TasteKey } from "@/lib/gacha/barista";
import { PERSONAS } from "@/lib/gacha/barista-persona";
import { BaristaAdmin } from "./minigame-admin";

// バリスタEveryday 管理画面：基本設定／お客様／材料（コーヒーのカスタム）
type Cust = { id: string; sprite: number; name: string; emoji: string; persona: string; tail: string; hello: string; q: string; a: string; bye: [string, string]; base: Record<TasteKey, number>; enabled: boolean; custom: boolean; edited: boolean };
type It = { cat: Category; item: { id: string; name: string; emoji: string; rank: number; note: string; d: Partial<Record<TasteKey, number>>; bases?: string[] }; enabled: boolean; custom: boolean; edited: boolean; locked: boolean };
const BASES = [["espresso", "エスプレッソ"], ["drip", "ドリップ"], ["cold", "コールド"]] as const;
const tabCls = (on: boolean) => `min-h-12 flex-1 rounded-full border-2 text-sm font-bold ${on ? "border-primary bg-accent-soft" : "border-border"}`;

export function BaristaAdminPage() {
  const [tab, setTab] = useState<"cfg" | "cust" | "item">("cfg");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <button type="button" className={tabCls(tab === "cfg")} onClick={() => setTab("cfg")}>基本設定</button>
        <button type="button" className={tabCls(tab === "cust")} onClick={() => setTab("cust")}>🐾 お客様</button>
        <button type="button" className={tabCls(tab === "item")} onClick={() => setTab("item")}>☕ 材料・カスタム</button>
      </div>
      {tab === "cfg" ? <BaristaAdmin /> : tab === "cust" ? <Customers /> : <Items />}
    </div>
  );
}

const toNum = (v: string) => (v.trim() === "" ? NaN : Number(v));

// ---- お客様 ----
type CForm = { id?: string; sprite: number; name: string; emoji: string; persona: string; tail: string; hello: string; q: string; a: string; bye0: string; bye1: string; base: Record<TasteKey, string>; enabled: boolean };
const blankC = (): CForm => ({ sprite: 0, name: "", emoji: "🐾", persona: "kind", tail: "", hello: "", q: "", a: "", bye0: "", bye1: "", base: { sweet: "50", bitter: "50", acid: "40", body: "50", aroma: "50", milk: "50", temp: "70" }, enabled: true });
const fromC = (c: Cust): CForm => ({ id: c.id, sprite: c.sprite, name: c.name, emoji: c.emoji, persona: c.persona, tail: c.tail, hello: c.hello, q: c.q, a: c.a, bye0: c.bye[0], bye1: c.bye[1], base: Object.fromEntries(TASTE_KEYS.map((k) => [k, String(c.base[k])])) as Record<TasteKey, string>, enabled: c.enabled });

function Customers() {
  const [list, setList] = useState<Cust[] | null>(null);
  const [f, setF] = useState<CForm | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await callApi<{ customers: Cust[] }>("GET", "/api/gacha/admin/barista/customers"); if (r.ok) setList(r.data.customers); else setErr(r.message); }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  async function put(body: unknown, ok: string) {
    setBusy(true); setErr(null); setMsg(null);
    const r = await callApi<{ customers: Cust[] }>("PUT", "/api/gacha/admin/barista/customers", body);
    setBusy(false);
    if (!r.ok) { setErr(r.message); return false; }
    setList(r.data.customers); setMsg(ok); return true;
  }
  async function save() {
    if (!f) return;
    const base = Object.fromEntries(TASTE_KEYS.map((k) => [k, toNum(f.base[k])])) as Record<TasteKey, number>;
    if (!TASTE_KEYS.every((k) => Number.isInteger(base[k]) && base[k] >= 0 && base[k] <= 100)) { setErr("好みの数字は、0〜100の整数で入力してください"); return; }
    if (!f.name.trim() || !f.hello.trim() || !f.q.trim() || !f.a.trim() || !f.bye0.trim() || !f.bye1.trim()) { setErr("名前・あいさつ・質問と答え・お別れのセリフは、すべて入力してください"); return; }
    const customer = { ...(f.id ? { id: f.id } : {}), sprite: f.sprite, name: f.name, emoji: f.emoji, persona: f.persona, tail: f.tail, hello: f.hello, q: f.q, a: f.a, bye: [f.bye0, f.bye1], base };
    if (await put({ op: "save", enabled: f.enabled, customer }, "保存しました")) setF(null);
  }
  if (!list) return <><ErrorText message={err} />{!err && <p className="py-6 text-center text-sm text-muted">読み込み中…</p>}</>;
  if (f) {
    const set = (p: Partial<CForm>) => setF({ ...f, ...p });
    return (
      <Card title={f.id ? "お客様を編集" : "お客様を追加"}>
        <Field label="絵（10種類ずつ。0〜19）">
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">{Array.from({ length: 20 }, (_, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <button key={i} type="button" onClick={() => set({ sprite: i })} aria-label={`絵${i}`} className={`flex aspect-square items-center justify-center rounded-xl border-2 ${f.sprite === i ? "border-primary bg-accent-soft" : "border-border"}`}><img src={`/barista/c${i}.png`} alt="" className="h-full w-full object-contain p-1" style={{ imageRendering: "pixelated" }} /></button>
          ))}</div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="名前（12文字まで）"><input className={inputClass} value={f.name} maxLength={12} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="絵文字"><input className={inputClass} value={f.emoji} maxLength={8} onChange={(e) => set({ emoji: e.target.value })} /></Field>
          <Field label="性格（しゃべり方）"><select className={inputClass} value={f.persona} onChange={(e) => set({ persona: e.target.value })}>{PERSONAS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
          <Field label="口ぐせ（語尾）" hint="例：にゃ・ですわ・だべ"><input className={inputClass} value={f.tail} maxLength={8} onChange={(e) => set({ tail: e.target.value })} /></Field>
        </div>
        <Field label="来店のあいさつ"><input className={inputClass} value={f.hello} maxLength={60} onChange={(e) => set({ hello: e.target.value })} /></Field>
        <Field label="その人だけの質問"><input className={inputClass} value={f.q} maxLength={40} onChange={(e) => set({ q: e.target.value })} /></Field>
        <Field label="その答え"><input className={inputClass} value={f.a} maxLength={100} onChange={(e) => set({ a: e.target.value })} /></Field>
        <Field label="お別れのセリフ（満足したとき）"><input className={inputClass} value={f.bye0} maxLength={60} onChange={(e) => set({ bye0: e.target.value })} /></Field>
        <Field label="お別れのセリフ（満足しなかったとき）"><input className={inputClass} value={f.bye1} maxLength={60} onChange={(e) => set({ bye1: e.target.value })} /></Field>
        <Field label="ふだんの好み（0〜100）" hint="気分によって、ここから少し変わります">
          <div className="grid grid-cols-4 gap-2">{TASTE_KEYS.map((k) => <label key={k} className="text-xs">{TASTE_LABEL[k]}<input className={inputClass} inputMode="numeric" value={f.base[k]} onChange={(e) => set({ base: { ...f.base, [k]: e.target.value } })} /></label>)}</div>
        </Field>
        <label className="mb-3 flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5" checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />このお客様を来店させる</label>
        <ErrorText message={err} />
        <div className="flex gap-2"><Button busy={busy} onClick={save}>保存する</Button><Button variant="ghost" onClick={() => { setF(null); setErr(null); }}>やめる</Button></div>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">来店するお客様は {list.filter((c) => c.enabled).length} 人（全部で {list.length} 人）。最初から入っているお客様も、しゃべり方や好みを編集できます。</p>
      <div><Button onClick={() => { setF(blankC()); setErr(null); setMsg(null); }}>＋ お客様を追加</Button></div>
      {msg && <p role="status" className="text-sm font-bold text-primary">{msg}</p>}
      <ErrorText message={err} />
      <ul className="flex flex-col gap-2">
        {list.map((c) => (
          <li key={c.id} className={`flex items-center gap-3 rounded-2xl border border-border p-2 ${c.enabled ? "" : "opacity-60"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/barista/c${c.sprite}.png`} alt="" className="h-14 w-14 shrink-0 object-contain" style={{ imageRendering: "pixelated" }} />
            <div className="min-w-0 flex-1 text-sm"><p className="font-bold">{c.emoji} {c.name}{c.custom ? "（追加）" : c.edited ? "（編集ずみ）" : ""}{c.enabled ? "" : "（おやすみ中）"}</p><p className="truncate text-xs text-muted">{PERSONAS.find((p) => p.id === c.persona)?.label}{c.tail ? `／「${c.tail}」` : ""}</p></div>
            <div className="flex shrink-0 flex-col gap-1">
              <Button variant="ghost" onClick={() => { setF(fromC(c)); setErr(null); setMsg(null); }}>編集</Button>
              <Button variant="ghost" busy={busy} onClick={() => void put({ op: "save", enabled: !c.enabled, customer: { id: c.id, sprite: c.sprite, name: c.name, emoji: c.emoji, persona: c.persona, tail: c.tail, hello: c.hello, q: c.q, a: c.a, bye: c.bye, base: c.base } }, c.enabled ? "おやすみにしました" : "来店するようにしました")}>{c.enabled ? "おやすみ" : "復活"}</Button>
              {(c.custom || c.edited) && <ConfirmButton label={c.custom ? "削除" : "元に戻す"} message={c.custom ? `${c.name} を削除しますか？` : `${c.name} を最初の設定に戻しますか？`} confirmLabel={c.custom ? "削除する" : "戻す"} busy={busy} onConfirm={() => void put({ op: "remove", id: c.id }, c.custom ? "削除しました" : "元に戻しました")} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- 材料・コーヒーのカスタム ----
type IForm = { id?: string; cat: Category; name: string; emoji: string; rank: string; note: string; d: Record<TasteKey, string>; bases: string[]; enabled: boolean; locked: boolean };
const blankI = (cat: Category): IForm => ({ cat, name: "", emoji: "☕", rank: "1", note: "", d: Object.fromEntries(TASTE_KEYS.map((k) => [k, "0"])) as Record<TasteKey, string>, bases: ["espresso", "drip", "cold"], enabled: true, locked: false });
const fromI = (x: It): IForm => ({ id: x.item.id, cat: x.cat, name: x.item.name, emoji: x.item.emoji, rank: String(x.item.rank), note: x.item.note, d: Object.fromEntries(TASTE_KEYS.map((k) => [k, String(x.item.d[k] ?? 0)])) as Record<TasteKey, string>, bases: x.item.bases ?? [], enabled: x.enabled, locked: x.locked });
const ALL_CATS = Object.keys(CATEGORY_LABEL) as Category[];

function Items() {
  const [list, setList] = useState<It[] | null>(null);
  const [cat, setCat] = useState<Category>("bean");
  const [f, setF] = useState<IForm | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await callApi<{ items: It[] }>("GET", "/api/gacha/admin/barista/items"); if (r.ok) setList(r.data.items); else setErr(r.message); }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  async function put(body: unknown, ok: string) {
    setBusy(true); setErr(null); setMsg(null);
    const r = await callApi<{ items: It[] }>("PUT", "/api/gacha/admin/barista/items", body);
    setBusy(false);
    if (!r.ok) { setErr(r.message); return false; }
    setList(r.data.items); setMsg(ok); return true;
  }
  async function save() {
    if (!f) return;
    const rank = toNum(f.rank);
    if (!Number.isInteger(rank) || rank < 1 || rank > 10) { setErr("解放ランクは、1〜10の整数で入力してください"); return; }
    const d = Object.fromEntries(TASTE_KEYS.map((k) => [k, toNum(f.d[k])])) as Record<TasteKey, number>;
    if (!TASTE_KEYS.every((k) => Number.isInteger(d[k]) && d[k] >= -60 && d[k] <= 60)) { setErr("味の変化は、-60〜60の整数で入力してください"); return; }
    if (!f.name.trim()) { setErr("名前を入力してください"); return; }
    if (f.cat === "ext" && f.bases.length === 0) { setErr("抽出方法は、使えるベースを1つ以上えらんでください"); return; }
    const item = { ...(f.id ? { id: f.id } : {}), name: f.name, emoji: f.emoji, rank, note: f.note, d, ...(f.cat === "ext" ? { bases: f.bases } : {}) };
    if (await put({ op: "save", cat: f.cat, enabled: f.enabled, item }, "保存しました")) setF(null);
  }
  if (!list) return <><ErrorText message={err} />{!err && <p className="py-6 text-center text-sm text-muted">読み込み中…</p>}</>;
  if (f) {
    const set = (p: Partial<IForm>) => setF({ ...f, ...p });
    return (
      <Card title={`${f.id ? "編集" : "追加"}：${CATEGORY_LABEL[f.cat]}`}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="名前（20文字まで）"><input className={inputClass} value={f.name} maxLength={20} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="絵文字"><input className={inputClass} value={f.emoji} maxLength={8} onChange={(e) => set({ emoji: e.target.value })} /></Field>
          <Field label="解放ランク（1〜10）"><input className={inputClass} inputMode="numeric" value={f.rank} onChange={(e) => set({ rank: e.target.value })} /></Field>
        </div>
        <Field label="ひとこと説明"><input className={inputClass} value={f.note} maxLength={50} onChange={(e) => set({ note: e.target.value })} /></Field>
        <Field label="味への影響（-60〜60）" hint="プラスで強くなり、マイナスで弱くなります">
          <div className="grid grid-cols-4 gap-2">{TASTE_KEYS.map((k) => <label key={k} className="text-xs">{TASTE_LABEL[k]}<input className={inputClass} inputMode="numeric" value={f.d[k]} onChange={(e) => set({ d: { ...f.d, [k]: e.target.value } })} /></label>)}</div>
        </Field>
        {f.cat === "ext" && (
          <Field label="使えるベース" group>
            <div className="flex flex-wrap gap-3">{BASES.map(([id, label]) => <label key={id} className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5" checked={f.bases.includes(id)} onChange={(e) => set({ bases: e.target.checked ? [...f.bases, id] : f.bases.filter((b) => b !== id) })} />{label}</label>)}</div>
          </Field>
        )}
        {f.locked ? <p className="mb-3 text-xs text-muted">これは、ゲームに必要な材料なので、かくせません。</p> : <label className="mb-3 flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5" checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />ゲームで使えるようにする</label>}
        <ErrorText message={err} />
        <div className="flex gap-2"><Button busy={busy} onClick={save}>保存する</Button><Button variant="ghost" onClick={() => { setF(null); setErr(null); }}>やめる</Button></div>
      </Card>
    );
  }
  const shown = list.filter((x) => x.cat === cat);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">{ALL_CATS.map((c) => <button key={c} type="button" onClick={() => setCat(c)} className={`min-h-11 rounded-full border-2 px-4 text-sm font-bold ${cat === c ? "border-primary bg-accent-soft" : "border-border"}`}>{CATEGORY_LABEL[c]}</button>)}</div>
      {CUSTOM_CATEGORIES.includes(cat) ? <div><Button onClick={() => { setF(blankI(cat)); setErr(null); setMsg(null); }}>＋ {CATEGORY_LABEL[cat]}を追加</Button></div> : <p className="text-xs text-muted">{CATEGORY_LABEL[cat]}は、いまある材料の編集だけできます（追加はできません）。</p>}
      {msg && <p role="status" className="text-sm font-bold text-primary">{msg}</p>}
      <ErrorText message={err} />
      <ul className="flex flex-col gap-2">
        {shown.map((x) => (
          <li key={x.item.id} className={`flex items-center gap-3 rounded-2xl border border-border p-2 ${x.enabled ? "" : "opacity-60"}`}>
            <span className="text-3xl" aria-hidden><ItemIcon emoji={x.item.emoji} /></span>
            <div className="min-w-0 flex-1 text-sm"><p className="font-bold">{x.item.name}{x.custom ? "（追加）" : x.edited ? "（編集ずみ）" : ""}{x.enabled ? "" : "（かくしています）"}</p><p className="truncate text-xs text-muted">ランク{x.item.rank}　{TASTE_KEYS.filter((k) => x.item.d[k]).map((k) => `${TASTE_LABEL[k]}${(x.item.d[k] ?? 0) > 0 ? "+" : ""}${x.item.d[k]}`).join(" ") || "味の変化なし"}</p></div>
            <div className="flex shrink-0 flex-col gap-1">
              <Button variant="ghost" onClick={() => { setF(fromI(x)); setErr(null); setMsg(null); }}>編集</Button>
              {(x.custom || x.edited) && <ConfirmButton label={x.custom ? "削除" : "元に戻す"} message={x.custom ? `${x.item.name} を削除しますか？` : `${x.item.name} を最初の設定に戻しますか？`} confirmLabel={x.custom ? "削除する" : "戻す"} busy={busy} onConfirm={() => void put({ op: "remove", cat: x.cat, id: x.item.id }, x.custom ? "削除しました" : "元に戻しました")} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
