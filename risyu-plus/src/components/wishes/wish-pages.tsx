"use client";
import { Avatar, Who, usePeople } from "@/components/people";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, DateField, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { formatYen } from "@/lib/money-calc";
import { todayJst } from "@/components/money/use-money";

type Wish = {
  id: string; ownerName: string; name: string; imageUrl: string | null; productUrl: string | null; price: number | null;
  category: string | null; memo: string; rating: number; plannedOn: string | null; purchased: boolean;
  purchasedOn: string | null; version: number; mine: boolean;
};
type ListData = { wishes: Wish[]; truncated: boolean; categories: string[]; me: { id: string; nickname: string } };

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
const jdate = (s: string) => `${Number(s.slice(0, 4))}/${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
const SORTS = [["rating", "ほしい度"], ["price", "価格"], ["planned", "購入予定日"], ["created", "登録日"], ["name", "商品名"]] as const;

function Thumb({ url, size = 64 }: { url: string | null; size?: number }) {
  const [bad, setBad] = useState(false);
  if (!url || bad) return <div style={{ width: size, height: size }} className="shrink-0 rounded-lg bg-accent-soft" aria-hidden="true" />;
  // 外部の画像URLをそのまま表示する（参照元は送らない）
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)}
    style={{ width: size, height: size }} className="shrink-0 rounded-lg object-cover" />;
}


// ---------- カテゴリ入力（入力中に、候補を入力欄のすぐ下に出す） ----------
function CategoryInput({ value, categories, onChange }: { value: string; categories: string[]; onChange: (v: string) => void }) {
  const typed = value.trim().toLowerCase();
  // 入力中も、登録済みのカテゴリを入力欄のすぐ下に出しておく（入力した文字を含むものを前に並べる）
  const list = [...categories].sort((x, y) => Number(y.toLowerCase().includes(typed)) - Number(x.toLowerCase().includes(typed))).slice(0, 12);
  return (
    <div>
      <input name="category" className={inputClass} value={value} maxLength={20} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      {list.length > 0 && (
        <ul aria-label="登録済みのカテゴリ（タップで入力）" className="mt-2 flex flex-wrap gap-2">
          {list.map((c) => (
            <li key={c}>
              <button type="button" onClick={() => onChange(c)} aria-pressed={c === value}
                className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${c === value ? "border-primary bg-accent-soft" : "border-border bg-field"} ${typed && !c.toLowerCase().includes(typed) ? "opacity-50" : ""}`}>{c}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- 画像：端末で小さくしてから保存する ----------
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const MAX = 720;
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)); const h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を処理できませんでした");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  for (const q of [0.8, 0.65, 0.5, 0.35]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length < 250_000) return url;
  }
  throw new Error("画像が大きすぎます。別の画像を選んでください");
}

function ImagePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const data = await shrink(file);
      const r = await callApi<{ url: string }>("POST", "/api/wish-images", { data });
      if (r.ok) onChange(r.data.url); else setError(r.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "この画像は使えませんでした。別の画像を選んでください");
    } finally { setBusy(false); }
  }
  return (
    <div className="flex flex-col gap-2">
      {value && <Thumb url={value} size={120} />}
      <div className="flex flex-wrap items-center gap-2">
        <label className={`flex min-h-11 cursor-pointer items-center rounded-full border border-border bg-field px-4 text-sm font-semibold ${busy ? "opacity-60" : ""}`}>
          {busy ? "保存中…" : value ? "画像を変える" : "画像を選ぶ"}
          <input type="file" name="imageFile" accept="image/*" className="sr-only" disabled={busy}
            onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {value && <button type="button" onClick={() => onChange("")} className="min-h-11 rounded-full border border-border bg-field px-4 text-sm font-semibold">画像を消す</button>}
      </div>
      <ErrorText message={error} />
    </div>
  );
}

// ---------- 一覧 ----------
export function WishList() {
  const people = usePeople();
  const [owner, setOwner] = useState<"me" | "partner">("me");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("open");
  const [category, setCategory] = useState("");
  const [ratingMin, setRatingMin] = useState("");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [sort, setSort] = useState("rating");
  const [dir, setDir] = useState("desc");
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const num = (s: string) => s.replace(/[^\d]/g, "");
    const p = new URLSearchParams({ owner, status, sort, dir });
    if (q.trim()) p.set("q", q.trim());
    if (category) p.set("category", category);
    if (ratingMin) p.set("ratingMin", ratingMin);
    if (num(priceMin)) p.set("priceMin", num(priceMin));
    if (num(priceMax)) p.set("priceMax", num(priceMax));
    const t = setTimeout(() => {
      callApi<ListData>("GET", `/api/wishes?${p}`).then((r) => {
        if (!alive) return;
        if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
      });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [owner, q, status, category, ratingMin, priceMin, priceMax, sort, dir]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-primary">ほしいもの</h1>
        <Link href="/wishes/new" className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-primary-text shadow-sm">＋ 追加</Link>
      </div>
      <div role="tablist" aria-label="表示する人" className="grid grid-cols-2 gap-2">
        {([["me", "自分"], ["partner", "相手"]] as const).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={owner === v} onClick={() => setOwner(v)}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold ${owner === v ? "border-primary bg-primary text-primary-text" : "border-border bg-surface"}`}>
            <Avatar person={v === "me" ? people.me : people.partner} size="sm" />{label}のほしいもの</button>
        ))}
      </div>
      <Card>
        <Field label="検索（商品名・メモ）"><input className={inputClass} value={q} maxLength={50} onChange={(e) => setQ(e.target.value)} /></Field>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm text-accent-strong">絞り込み・並び替え</summary>
          <div className="mt-2 grid grid-cols-2 gap-x-3">
            <Field label="購入状態">
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="open">未購入</option><option value="done">購入済み</option><option value="all">すべて</option>
              </select>
            </Field>
            <Field label="カテゴリ">
              <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">すべて</option>
                {data?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="ほしい度">
              <select className={inputClass} value={ratingMin} onChange={(e) => setRatingMin(e.target.value)}>
                <option value="">指定なし</option>
                {[5, 4, 3, 2].map((n) => <option key={n} value={n}>★{n}以上</option>)}
              </select>
            </Field>
            <div />
            <Field label="価格（下限・円）"><input className={inputClass} inputMode="numeric" value={priceMin} onChange={(e) => setPriceMin(e.target.value)} /></Field>
            <Field label="価格（上限・円）"><input className={inputClass} inputMode="numeric" value={priceMax} onChange={(e) => setPriceMax(e.target.value)} /></Field>
            <Field label="並び替え">
              <select className={inputClass} value={sort} onChange={(e) => setSort(e.target.value)}>
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="順序">
              <select className={inputClass} value={dir} onChange={(e) => setDir(e.target.value)}>
                <option value="desc">大きい・新しい順</option><option value="asc">小さい・古い順</option>
              </select>
            </Field>
          </div>
        </details>
      </Card>
      <ErrorText message={error} />
      {!data && !error && <p className="text-sm text-muted">読み込み中…</p>}
      {data && data.wishes.length === 0 && (
        <p className="rounded-2xl border border-border bg-surface p-5 text-center text-sm text-muted">
          {owner === "me" ? "条件に合うほしいものはありません。" : "相手のほしいものは、条件に合うものがありません。"}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {data?.wishes.map((w) => (
          <li key={w.id}>
            <Link href={`/wishes/${w.id}`} className="flex min-h-16 gap-3 rounded-2xl border border-border bg-surface p-3">
              <Thumb url={w.imageUrl} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block text-sm text-accent-strong" aria-label={`ほしい度 ${w.rating}`}>{stars(w.rating)}</span>
                <span className="block text-xs text-muted">
                  {[w.price !== null ? formatYen(w.price) : null, w.category, w.plannedOn ? `予定 ${jdate(w.plannedOn)}` : null].filter(Boolean).join("・")}
                </span>
              </span>
              {w.purchased && <span className="self-start rounded-full bg-accent-soft px-2 py-0.5 text-xs">購入済み</span>}
            </Link>
          </li>
        ))}
      </ul>
      {data?.truncated && <p className="text-xs text-muted">件数が多いため、先頭500件のみ表示しています。絞り込んでください。</p>}
    </div>
  );
}

// ---------- 入力フォーム（新規・編集で共通） ----------
type FormState = {
  name: string; imageUrl: string; productUrl: string; price: string; category: string; memo: string;
  rating: number; plannedOn: string; purchased: boolean; purchasedOn: string;
};
const emptyForm: FormState = { name: "", imageUrl: "", productUrl: "", price: "", category: "", memo: "", rating: 3, plannedOn: "", purchased: false, purchasedOn: "" };
const fromWish = (w: Wish): FormState => ({
  name: w.name, imageUrl: w.imageUrl ?? "", productUrl: w.productUrl ?? "", price: w.price === null ? "" : String(w.price),
  category: w.category ?? "", memo: w.memo, rating: w.rating, plannedOn: w.plannedOn ?? "", purchased: w.purchased, purchasedOn: w.purchasedOn ?? "",
});

function WishForm({ initial, categories, submitLabel, busy, error, onSubmit }: {
  initial: FormState; categories: string[]; submitLabel: string; busy: boolean; error: string | null; onSubmit: (body: Record<string, unknown>) => void;
}) {
  const [f, setF] = useState(initial);
  const [localError, setLocalError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const digits = f.price.replace(/[,\s]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    if (digits !== "" && !/^\d{1,10}$/.test(digits)) { setLocalError("価格は0以上の整数（円）で入力してください"); return; }
    setLocalError(null);
    onSubmit({
      name: f.name, imageUrl: f.imageUrl, productUrl: f.productUrl, price: digits === "" ? null : Number(digits),
      category: f.category, memo: f.memo, rating: f.rating, plannedOn: f.plannedOn || null,
      purchased: f.purchased, purchasedOn: f.purchased ? f.purchasedOn || null : null,
    });
  }
  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <Field label="商品名（必須・50文字まで）"><input name="name" className={inputClass} value={f.name} maxLength={50} required onChange={(e) => set("name", e.target.value)} /></Field>
      <Field label={<span className="inline-flex items-center gap-2">ほしい度<button type="button" aria-label="ほしい度の目安を見る" onClick={() => setHelp(true)} className="inline-flex size-6 items-center justify-center rounded-full border border-border bg-field text-xs font-bold">？</button></span>} group>
        <div className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm ${f.rating === n ? "border-primary bg-accent-soft font-semibold" : "border-border bg-field"}`}>
              <input type="radio" name="rating" className="sr-only" checked={f.rating === n} onChange={() => set("rating", n)} />
              <span aria-label={`${n}`}>★{n}</span>
            </label>
          ))}
        </div>
      </Field>
      <Field label="価格（円・任意）"><input name="price" className={inputClass} inputMode="numeric" value={f.price} onChange={(e) => set("price", e.target.value)} /></Field>
      <Field label="カテゴリ（任意・自由入力）" hint="入力すると、登録済みのカテゴリが候補に出ます">
        <CategoryInput value={f.category} categories={categories} onChange={(v) => set("category", v)} />
      </Field>
      <Field label="画像（任意）" hint="写真を選ぶと、自動で小さくして保存します">
        <ImagePicker value={f.imageUrl} onChange={(v) => set("imageUrl", v)} />
      </Field>
      <Field label="購入予定日（任意）">
        <DateField name="plannedOn" value={f.plannedOn} onChange={(v) => set("plannedOn", v)} />
      </Field>
      <Field label="メモ（300文字まで）"><textarea name="memo" rows={3} className={inputClass} value={f.memo} maxLength={300} onChange={(e) => set("memo", e.target.value)} /></Field>
      <label className="mb-4 flex min-h-11 items-center gap-3">
        <input type="checkbox" name="purchased" className="size-5" checked={f.purchased} onChange={(e) => set("purchased", e.target.checked)} />
        <span className="text-sm font-medium">購入済み</span>
      </label>
      {f.purchased && (
        <Field label="購入日（任意）">
          <DateField name="purchasedOn" value={f.purchasedOn} max={todayJst()} onChange={(v) => set("purchasedOn", v)} />
        </Field>
      )}
      <Button type="submit" busy={busy}>{submitLabel}</Button>
      <Modal open={help} onClose={() => setHelp(false)} title="ほしい度の目安">
        <ul className="flex flex-col gap-2 text-sm">
          {[["☆1", "ちょっとほしい、あったら嬉しい"], ["☆2", "ほしいか、少し気になっている"], ["☆3", "けっこうほしい、できれば手に入れたい"], ["☆4", "かなりほしい、優先して手に入れたい"], ["☆5", "絶対ほしい！、どうしても手に入れたい！"]].map(([k, v]) => (
            <li key={k} className="flex gap-3 rounded-xl bg-accent-soft/50 p-2"><b className="w-9 shrink-0">{k}</b><span>{v}</span></li>
          ))}
        </ul>
      </Modal>
    </form>
  );
}

// ---------- 新規登録 ----------
export function NewWish() {
  const router = useRouter();
  const [categories, setCategories] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    callApi<ListData>("GET", "/api/wishes?status=all").then((r) => { if (alive && r.ok) setCategories(r.data.categories); });
    return () => { alive = false; };
  }, []);
  async function create(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi<{ wish: Wish }>("POST", "/api/wishes", body);
    setBusy(false);
    if (r.ok) router.replace(`/wishes/${r.data.wish.id}`); else setError(r.message);
  }
  return (
    <div className="flex flex-col gap-4">
      <Link href="/wishes" className="text-sm text-accent-strong underline">← ほしいものへ</Link>
      <Card title="ほしいものを追加">
        <WishForm initial={emptyForm} categories={categories} submitLabel="追加する" busy={busy} error={error} onSubmit={create} />
      </Card>
    </div>
  );
}

// ---------- 詳細（自分の分は編集・削除、相手の分は閲覧のみ） ----------
export function WishDetail({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<{ wish: Wish; categories: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await callApi<{ wish: Wish; categories: string[] }>("GET", `/api/wishes/${id}`);
    if (r.ok) { setData(r.data); setError(null); } else if (r.status === 404) setNotFound(true); else setError(r.message);
  }, [id]);
  useEffect(() => {
    let alive = true;
    callApi<{ wish: Wish; categories: string[] }>("GET", `/api/wishes/${id}`).then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data); else if (r.status === 404) setNotFound(true); else setError(r.message);
    });
    return () => { alive = false; };
  }, [id]);

  if (notFound) return <div className="flex flex-col gap-3"><p>そのほしいものは見つかりません（削除された可能性があります）。</p><Link href="/wishes" className="text-accent-strong underline">一覧へ戻る</Link></div>;
  if (!data) return <div><ErrorText message={error} />{!error && <p className="text-sm text-muted">読み込み中…</p>}</div>;
  const w = data.wish;

  async function save(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setActionError(null);
    const r = await callApi("PATCH", `/api/wishes/${id}`, { ...body, expectedVersion: w.version });
    setBusy(false);
    if (r.ok) { setEditing(false); load(); } else setActionError(r.message);
  }
  async function remove() {
    if (busy) return;
    setBusy(true); setActionError(null);
    const r = await callApi("DELETE", `/api/wishes/${id}`);
    setBusy(false);
    if (r.ok) router.replace("/wishes"); else setActionError(r.message);
  }
  const asBody = (over: Partial<FormState>) => {
    const s = { ...fromWish(w), ...over };
    return { name: s.name, imageUrl: s.imageUrl, productUrl: s.productUrl, price: s.price === "" ? null : Number(s.price), category: s.category, memo: s.memo,
      rating: s.rating, plannedOn: s.plannedOn || null, purchased: s.purchased, purchasedOn: s.purchased ? s.purchasedOn || null : null };
  };

  return (
    <div className="flex flex-col gap-4">
      <Link href="/wishes" className="text-sm text-accent-strong underline">← ほしいものへ</Link>
      <ErrorText message={actionError} />
      {editing ? (
        <Card title="編集">
          <WishForm initial={fromWish(w)} categories={data.categories} submitLabel="保存する" busy={busy} error={null} onSubmit={save} />
          <div className="mt-3"><Button type="button" variant="ghost" onClick={() => setEditing(false)}>やめる</Button></div>
        </Card>
      ) : (
        <Card>
          <div className="mb-3 flex gap-3">
            <Thumb url={w.imageUrl} size={96} />
            <div className="min-w-0">
              <h1 className="break-words text-lg font-semibold">{w.name}</h1>
              <p className="text-accent-strong" aria-label={`ほしい度 ${w.rating}`}>{stars(w.rating)}</p>
              {w.purchased && <span className="mt-1 inline-block rounded-full bg-accent-soft px-2 py-0.5 text-xs">購入済み{w.purchasedOn ? `（${jdate(w.purchasedOn)}）` : ""}</span>}
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">持ち主</dt><dd><Who name={w.ownerName} size="xs" /></dd>
            <dt className="text-muted">価格</dt><dd>{w.price !== null ? formatYen(w.price) : "未入力"}</dd>
            <dt className="text-muted">カテゴリ</dt><dd>{w.category ?? "未入力"}</dd>
            <dt className="text-muted">購入予定日</dt><dd>{w.plannedOn ? jdate(w.plannedOn) : "未入力"}</dd>
            <dt className="text-muted">商品ページ</dt>
            <dd className="break-all">{w.productUrl ? <a href={w.productUrl} target="_blank" rel="noopener noreferrer" className="text-accent-strong underline">開く（外部サイト）</a> : "未入力"}</dd>
          </dl>
          {w.memo && <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-field p-3 text-sm">{w.memo}</p>}
        </Card>
      )}
      {!editing && (w.mine ? (
        <div className="flex flex-col gap-2">
          <Button type="button" onClick={() => setEditing(true)}>編集する</Button>
          {!w.purchased ? (
            <ConfirmButton variant="ghost" label="購入済みにする" confirmLabel="購入済みにする" busy={busy}
              message="購入済みにします。購入日は今日（日本時間）で記録します。" onConfirm={async () => {
                setBusy(true); setActionError(null);
                const r = await callApi("PATCH", `/api/wishes/${id}`, { ...asBody({ purchased: true, purchasedOn: todayJst() }), expectedVersion: w.version });
                setBusy(false);
                if (r.ok) load(); else setActionError(r.message);
              }} />
          ) : (
            <ConfirmButton variant="ghost" label="未購入に戻す" confirmLabel="戻す" busy={busy}
              message="未購入に戻します。購入日は消えます。" onConfirm={async () => {
                setBusy(true); setActionError(null);
                const r = await callApi("PATCH", `/api/wishes/${id}`, { ...asBody({ purchased: false, purchasedOn: "" }), expectedVersion: w.version });
                setBusy(false);
                if (r.ok) load(); else setActionError(r.message);
              }} />
          )}
          <ConfirmButton label="削除する" confirmLabel="削除する" busy={busy} message="このほしいものを削除します。元に戻せません。" onConfirm={remove} />
        </div>
      ) : <p className="text-sm text-muted">{w.ownerName}さんのほしいものです（閲覧のみ）。</p>)}
    </div>
  );
}
