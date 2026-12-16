/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { CATEGORY_LABEL } from "@/lib/gacha/avatar";
import { RARITIES, ratesTotal, type Category, type Rarity, type Rates } from "@/lib/gacha/engine";

type Theme = { id: string; name: string; description: string | null; kind: "event" | "permanent"; imagePath: string | null; startsAt: string; endsAt: string | null; sortOrder: number; published: boolean };
type Part = { id: string; themeId: string; name: string; description: string | null; category: Category; rarity: Rarity; imagePath: string | null; inPool: boolean; owned: number };
type Settings = { loginBase: number; loginStep: number; loginStepMax: number; milestones: Record<string, number>; questReward: number; questAllBonus: number };
type Ev = { id: string; name: string; onDate: string; days: number; tickets: number; recurring: boolean; targetUser: string | null; enabled: boolean };
type QuestDef = { id: string; label: string; kind: string; reward: number | null; enabled: boolean };
type Overview = { themes: Theme[]; parts: Part[]; rates: Rates; settings: Settings; events: Ev[]; quests: QuestDef[]; questKinds: { kind: string; label: string }[]; users: { id: string; nickname: string }[] };
const TABS = ["テーマ", "パーツ", "確率", "ボーナス", "イベント"] as const;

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
    const k = Math.min(1, 720 / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.7, 0.55]) { const u = c.toDataURL("image/jpeg", q); if (u.length < 330_000) return u.split(",")[1]; }
    throw new Error("big");
  } finally { URL.revokeObjectURL(url); }
}

function ImageField({ kind, value, onChange }: { kind: "part" | "theme"; value: string | null; onChange: (p: string | null) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function pick(f: File | undefined) {
    if (!f) return;
    setErr(null); setBusy(true);
    try {
      const data = kind === "theme" ? await shrinkJpeg(f) : await readBase64(f);
      const r = await callApi<{ path: string }>("POST", "/api/gacha/admin/images", { mime: kind === "theme" ? "image/jpeg" : "image/png", kind, data });
      if (r.ok) onChange(r.data.path); else setErr(r.message);
    } catch { setErr("画像を読み込めませんでした"); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" width={kind === "part" ? 48 : 96} style={{ imageRendering: kind === "part" ? "pixelated" : "auto", maxHeight: 96 }} className="rounded-xl border border-border bg-accent-soft" /> : <span className="text-xs text-muted">画像なし</span>}
        <label className="btn rounded-full bg-accent-soft px-3 py-2 text-xs font-bold">{busy ? "送信中…" : "画像を選ぶ"}
          <input type="file" accept={kind === "part" ? "image/png" : "image/*"} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {value && <button type="button" className="text-xs underline" onClick={() => onChange(null)}>外す</button>}
      </div>
      {kind === "part" && <p className="text-xs text-muted">64×96ピクセルの透過PNG（共通規格）</p>}
      <ErrorText message={err} />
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
      {tab === "確率" && <RatesTab d={d} reload={load} />}
      {tab === "ボーナス" && <BonusTab d={d} reload={load} />}
      {tab === "イベント" && <Events d={d} reload={load} />}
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

function Parts({ d, reload }: TabProps) {
  const [theme, setTheme] = useState(d.themes[0]?.id ?? "");
  const [edit, setEdit] = useState<Partial<Part> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = d.parts.filter((p) => p.themeId === theme);
  async function save() {
    if (!edit) return;
    setErr(null);
    const body = { themeId: theme, name: edit.name ?? "", description: edit.description || null, category: edit.category ?? "acc", rarity: edit.rarity ?? "N", imagePath: edit.imagePath ?? null, inPool: edit.inPool ?? true };
    const r = edit.id ? await callApi("PATCH", `/api/gacha/admin/parts/${edit.id}`, body) : await callApi("POST", "/api/gacha/admin/parts", body);
    if (!r.ok) { setErr(r.message); return; }
    setEdit(null); reload();
  }
  if (d.themes.length === 0) return <p className="text-sm text-muted">先にテーマを作ってください</p>;
  return (
    <>
      <select className={inputClass} aria-label="テーマ" value={theme} onChange={(e) => setTheme(e.target.value)}>{d.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <Button onClick={() => setEdit({ category: "acc", rarity: "N", inPool: true })}>＋ パーツを追加</Button>
      <ErrorText message={err} />
      <p className="text-xs text-muted">SECRETは、テーマごとに専用のパーツとして、レアリティ「SECRET」で登録します。</p>
      <ul className="flex flex-col gap-2">
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2">
            {p.imagePath ? <img src={p.imagePath} alt="" width={32} height={48} style={{ imageRendering: "pixelated" }} /> : <span className="h-12 w-8 rounded bg-accent-soft" />}
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{p.name}</p><p className="text-xs text-muted">{p.rarity}・{CATEGORY_LABEL[p.category]}・{p.inPool ? "排出する" : "排出しない"}・所持{p.owned}</p></div>
            <button type="button" className="btn btn-sm shrink-0 rounded-full border border-border bg-surface px-4 py-2 text-sm font-bold" onClick={() => setEdit(p)}>編集</button>
          </li>
        ))}
        {list.length === 0 && <li className="py-4 text-center text-sm text-muted">パーツがありません</li>}
      </ul>
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? "パーツを編集" : "パーツを追加"}>
        {edit && (
          <div className="flex flex-col gap-3">
            <Field label="パーツ名"><input className={inputClass} maxLength={40} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="説明（任意）"><input className={inputClass} maxLength={200} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="カテゴリ"><select className={inputClass} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as Category })}>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="レアリティ"><select className={inputClass} value={edit.rarity} onChange={(e) => setEdit({ ...edit, rarity: e.target.value as Rarity })}>{RARITIES.map((r) => <option key={r}>{r}</option>)}</select></Field>
            </div>
            <Field label="絵"><ImageField kind="part" value={edit.imagePath ?? null} onChange={(p) => setEdit({ ...edit, imagePath: p })} /></Field>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={edit.inPool ?? true} onChange={(e) => setEdit({ ...edit, inPool: e.target.checked })} />ガチャで排出する</label>
            <ErrorText message={err} />
            <Button onClick={save} disabled={!(edit.name ?? "").trim()}>保存</Button>
            {edit.id && <ConfirmButton label="このパーツを削除" message="削除しますか？（持っている人・引かれた記録があるパーツは削除できません）" confirmLabel="削除する" onConfirm={async () => { const r = await callApi("DELETE", `/api/gacha/admin/parts/${edit.id}`); if (r.ok) { setEdit(null); reload(); } else setErr(r.message); }} />}
          </div>
        )}
      </Modal>
    </>
  );
}

function RatesTab({ d, reload }: TabProps) {
  const [rates, setRates] = useState<Record<"normal" | "guaranteed", Record<Rarity, string>>>({
    normal: Object.fromEntries(RARITIES.map((r) => [r, String(d.rates.normal[r])])) as Record<Rarity, string>,
    guaranteed: Object.fromEntries(RARITIES.map((r) => [r, String(d.rates.guaranteed[r])])) as Record<Rarity, string>,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const parsed = (slot: "normal" | "guaranteed") => Object.fromEntries(RARITIES.map((r) => [r, num(rates[slot][r])])) as Record<Rarity, number>;
  const total = (slot: "normal" | "guaranteed") => ratesTotal(parsed(slot));
  const ok = (slot: "normal" | "guaranteed") => RARITIES.every((r) => Number.isFinite(parsed(slot)[r]) && parsed(slot)[r] >= 0) && Math.abs(total(slot) - 100) < 1e-6;
  async function save() {
    setErr(null); setMsg(null);
    const r = await callApi("PUT", "/api/gacha/admin/rates", { normal: parsed("normal"), guaranteed: parsed("guaranteed") });
    if (r.ok) { setMsg("保存しました"); reload(); } else setErr(r.message);
  }
  return (
    <>
      <p className="text-xs text-muted">ユーザーの画面には確率を出していません。公開前に、確率の表示が必要かを確認してください。</p>
      {(["normal", "guaranteed"] as const).map((slot) => (
        <Card key={slot} title={slot === "normal" ? "通常の1回ぶん（％）" : "10連の最後の1枠（R以上確定・％）"}>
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
      <Button onClick={save} disabled={!ok("normal") || !ok("guaranteed")}>保存</Button>
    </>
  );
}

function BonusTab({ d, reload }: TabProps) {
  const s = d.settings;
  const [f, setF] = useState({ loginBase: String(s.loginBase), loginStep: String(s.loginStep), loginStepMax: String(s.loginStepMax), questReward: String(s.questReward), questAllBonus: String(s.questAllBonus) });
  const [ms, setMs] = useState(Object.entries(s.milestones).map(([day, t]) => ({ day, t: String(t) })).sort((a, b) => Number(a.day) - Number(b.day)));
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null); setMsg(null);
    const milestones: Record<string, number> = {};
    for (const m of ms) { if (!m.day.trim() && !m.t.trim()) continue; milestones[String(num(m.day))] = num(m.t); }
    const body = { loginBase: num(f.loginBase), loginStep: num(f.loginStep), loginStepMax: num(f.loginStepMax), questReward: num(f.questReward), questAllBonus: num(f.questAllBonus), milestones };
    if (Object.values(body).some((v) => typeof v === "number" && !Number.isInteger(v))) { setErr("数字を入力してください"); return; }
    const r = await callApi("PUT", "/api/gacha/admin/settings", body);
    if (r.ok) { setMsg("保存しました"); reload(); } else setErr(r.message);
  }
  const row = (label: string, k: keyof typeof f, hint?: string) => (
    <Field label={label} hint={hint}><input inputMode="numeric" className={inputClass} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );
  return (
    <>
      <Card title="ログインボーナス（チケット）">
        <div className="flex flex-col gap-3">
          {row("基本の枚数", "loginBase")}
          {row("連続1日ごとに増える枚数", "loginStep")}
          {row("何日目まで増えるか", "loginStepMax", "例: 6 なら、7日目で増えるのが止まります")}
        </div>
      </Card>
      <Card title="節目のボーナス（追加の枚数）">
        <ul className="flex flex-col gap-2">
          {ms.map((m, i) => (
            <li key={i} className="flex items-center gap-2">
              <input inputMode="numeric" aria-label="連続日数" className={`${inputClass} w-24`} value={m.day} onChange={(e) => setMs(ms.map((x, j) => (j === i ? { ...x, day: e.target.value } : x)))} /><span className="text-sm">日目で＋</span>
              <input inputMode="numeric" aria-label="追加の枚数" className={inputClass} value={m.t} onChange={(e) => setMs(ms.map((x, j) => (j === i ? { ...x, t: e.target.value } : x)))} />
              <button type="button" aria-label="消す" className="min-h-11 min-w-9" onClick={() => setMs(ms.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ul>
        <button type="button" className="mt-2 text-sm underline" onClick={() => setMs([...ms, { day: "", t: "" }])}>＋ 節目を足す</button>
      </Card>
      <Card title="デイリークエスト（枚数）">
        <div className="flex flex-col gap-3">{row("1つ達成ごとの枚数", "questReward", "クエストごとの枚数を空にしたときに使います")}{row("全部達成のボーナス", "questAllBonus")}</div>
      </Card>
      <QuestList d={d} reload={reload} />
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
