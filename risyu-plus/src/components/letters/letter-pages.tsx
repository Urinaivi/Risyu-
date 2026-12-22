"use client";
import { Who } from "@/components/people";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";

type LetterType = "error" | "request" | "other";
type Letter = {
  id: string; type: LetterType; title: string; senderName: string; mine: boolean; createdAt: string;
  readAt: string | null; resolvedAt: string | null; resolvedByName: string | null; hidden: boolean; editedAt: string | null; body?: string; edits?: { type: LetterType; title: string; body: string; editedAt: string }[];
};
type ListData = { letters: Letter[]; unread: number; unseenResolutions: number; role: "admin" | "member" };

const TYPE_LABEL: Record<LetterType, string> = { error: "エラー報告", request: "機能要望", other: "その他" };
const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Chip({ children, strong }: { children: React.ReactNode; strong?: boolean }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs ${strong ? "bg-primary text-primary-text" : "bg-accent-soft"}`}>{children}</span>;
}

// ---------- 一覧 ----------
export function LetterList() {
  const [view, setView] = useState<"open" | "resolved" | "hidden">("open");
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    callApi<ListData>("GET", `/api/letters?view=${view}`).then((r) => {
      if (!alive) return;
      if (!r.ok) { setError(r.message); return; }
      setData(r.data); setError(null);
      // 解決済みになったお便りを一覧で見たら、通知は確認済みにする
      if (r.data.role === "member" && r.data.unseenResolutions > 0) void callApi("POST", "/api/letters/resolutions/seen", {});
    });
    return () => { alive = false; };
  }, [view]);

  const admin = data?.role === "admin";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-primary">お便り</h1>
        <Link href="/letters/new" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-text">＋ 送る</Link>
      </div>
      <p className="text-sm text-muted">エラーの報告や、ほしい機能を管理者に送ります。{admin ? "" : "送ったお便りは、あなただけが見られます。"}</p>
      {admin && (
        <div role="tablist" aria-label="表示" className="grid grid-cols-3 gap-2">
          {([["open", "未解決"], ["resolved", "解決済み"], ["hidden", "非表示"]] as const).map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={`min-h-11 rounded-xl border text-sm font-semibold ${view === v ? "border-primary bg-primary text-primary-text" : "border-border bg-surface"}`}>{l}</button>
          ))}
        </div>
      )}
      <ErrorText message={error} />
      {!data && !error && <p className="text-sm text-muted">読み込み中…</p>}
      {data && data.letters.length === 0 && <p className="rounded-2xl border border-border bg-surface p-5 text-center text-sm text-muted">お便りはありません。</p>}
      <ul className="flex flex-col gap-2">
        {data?.letters.map((l) => (
          <li key={l.id}>
            <Link href={`/letters/${l.id}`} className="block min-h-16 rounded-2xl border border-border bg-surface p-3">
              <span className="mb-1 flex flex-wrap items-center gap-1.5">
                {admin && !l.readAt && <Chip strong>未読</Chip>}
                <Chip>{TYPE_LABEL[l.type]}</Chip>
                {l.resolvedAt && <Chip>解決済み</Chip>}
                {!admin && !l.resolvedAt && (l.readAt ? <Chip>確認済み</Chip> : <Chip>送信済み</Chip>)}
              </span>
              <span className="block truncate font-medium">{l.title}</span>
              <span className="block text-xs text-muted">{admin && <><Who name={l.senderName} size="xs" />・</>}{fmt(l.createdAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- 送信 ----------
export function NewLetter() {
  const router = useRouter();
  const [type, setType] = useState<LetterType>("error");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi<{ letter: Letter }>("POST", "/api/letters", { type, title, body });
    setBusy(false);
    if (r.ok) router.replace(`/letters/${r.data.letter.id}`); else setError(r.message);
  }
  return (
    <div className="flex flex-col gap-4">
      <Link href="/letters" className="text-sm text-accent-strong underline">← お便りへ</Link>
      <Card title="お便りを送る">
        <form onSubmit={send}>
          <ErrorText message={error} />
          <Field label="種類" group>
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(TYPE_LABEL) as LetterType[]).map((t) => (
                <label key={t} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-center text-sm ${type === t ? "border-primary bg-accent-soft font-semibold" : "border-border bg-field"}`}>
                  <input type="radio" name="type" className="sr-only" checked={type === t} onChange={() => setType(t)} />
                  {TYPE_LABEL[t]}
                </label>
              ))}
            </div>
          </Field>
          <Field label="題名（50文字まで）"><input name="title" className={inputClass} value={title} maxLength={50} required onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="本文（任意・1000文字まで）" hint={`${Array.from(body).length} / 1000 文字`}>
            <textarea name="body" rows={7} className={inputClass} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <p className="mb-3 text-xs text-muted">パスワードなどの大事な情報は書かないでください。送ったあとも、解決される前なら編集できます（前の内容は履歴に残ります）。</p>
          <Button type="submit" busy={busy}>送る</Button>
        </form>
      </Card>
    </div>
  );
}

// ---------- 編集 ----------
function EditForm({ letter, onDone }: { letter: Letter; onDone: (l: Letter) => void }) {
  const [type, setType] = useState<LetterType>(letter.type);
  const [title, setTitle] = useState(letter.title);
  const [body, setBody] = useState(letter.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi<{ letter: Letter }>("PATCH", `/api/letters/${letter.id}`, { type, title, body });
    setBusy(false);
    if (r.ok) onDone(r.data.letter); else setError(r.message);
  }
  return (
    <form onSubmit={save}>
      <ErrorText message={error} />
      <Field label="種類" group>
        <div className="grid grid-cols-3 gap-1">
          {(Object.keys(TYPE_LABEL) as LetterType[]).map((t) => (
            <label key={t} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-2xl border text-center text-sm ${type === t ? "border-primary bg-accent-soft font-semibold" : "border-border bg-field"}`}>
              <input type="radio" name="edit-type" className="sr-only" checked={type === t} onChange={() => setType(t)} />
              {TYPE_LABEL[t]}
            </label>
          ))}
        </div>
      </Field>
      <Field label="題名（50文字まで）"><input name="title" className={inputClass} value={title} maxLength={50} required onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="本文（任意・1000文字まで）" hint={`${Array.from(body).length} / 1000 文字`}>
        <textarea name="body" rows={7} className={inputClass} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <p className="mb-3 text-xs text-muted">直す前の内容は、履歴として残ります。管理者には「修正されました」と通知されます。</p>
      <Button type="submit" busy={busy}>保存する</Button>
    </form>
  );
}

// ---------- 詳細 ----------
export function LetterDetail({ id }: { id: string }) {
  const [letter, setLetter] = useState<Letter | null>(null);
  const [role, setRole] = useState<"admin" | "member" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const [r, l] = await Promise.all([
      callApi<{ letter: Letter }>("GET", `/api/letters/${id}`),
      callApi<ListData>("GET", "/api/letters?view=open"),
    ]);
    if (r.ok) { setLetter(r.data.letter); setError(null); } else if (r.status === 404) setNotFound(true); else setError(r.message);
    if (l.ok) setRole(l.data.role);
  }, [id]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [r, l] = await Promise.all([
        callApi<{ letter: Letter }>("GET", `/api/letters/${id}`),
        callApi<ListData>("GET", "/api/letters?view=open"),
      ]);
      if (!alive) return;
      if (l.ok) setRole(l.data.role);
      if (!r.ok) { if (r.status === 404) setNotFound(true); else setError(r.message); return; }
      setLetter(r.data.letter);
      // 管理者が開いたら既読にする（一覧を開いただけでは既読にしない）
      if (l.ok && l.data.role === "admin" && !r.data.letter.readAt) {
        const m = await callApi<{ letter: Letter }>("POST", `/api/letters/${id}/read`, {});
        if (alive && m.ok) setLetter(m.data.letter);
      }
    })();
    return () => { alive = false; };
  }, [id]);

  async function act(action: "resolve" | "unresolve" | "hide") {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi<{ letter: Letter }>("POST", `/api/letters/${id}/${action}`, {});
    setBusy(false);
    if (r.ok) setLetter(r.data.letter); else setError(r.message);
    if (r.ok) void load();
  }

  if (notFound) return <div className="flex flex-col gap-3"><p>お便りが見つかりません。</p><Link href="/letters" className="text-accent-strong underline">一覧へ戻る</Link></div>;
  if (!letter) return <div><ErrorText message={error} />{!error && <p className="text-sm text-muted">読み込み中…</p>}</div>;
  const admin = role === "admin";
  return (
    <div className="flex flex-col gap-4">
      <Link href="/letters" className="text-sm text-accent-strong underline">← お便りへ</Link>
      <ErrorText message={error} />
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Chip>{TYPE_LABEL[letter.type]}</Chip>
          {letter.resolvedAt ? <Chip>解決済み</Chip> : <Chip>未解決</Chip>}
          {letter.hidden && <Chip>非表示</Chip>}
          {letter.editedAt && <Chip>編集済み</Chip>}
        </div>
        <h1 className="break-words text-lg font-semibold">{letter.title}</h1>
        <p className="mb-3 text-xs text-muted"><Who name={letter.senderName} size="xs" />・{fmt(letter.createdAt)}</p>
        {letter.body && <p className="whitespace-pre-wrap break-words rounded-xl bg-field p-3 text-sm">{letter.body}</p>}
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted">
          <dt>確認</dt><dd>{letter.readAt ? fmt(letter.readAt) : "まだ確認されていません"}</dd>
          {letter.resolvedAt && <><dt>解決</dt><dd>{fmt(letter.resolvedAt)}（{letter.resolvedByName}）</dd></>}
          {letter.editedAt && <><dt>編集</dt><dd>{fmt(letter.editedAt)}</dd></>}
        </dl>
      </Card>
      {letter.mine && !letter.resolvedAt && !letter.hidden && (
        <>
          <Button type="button" variant="ghost" onClick={() => setEditing(true)}>✏️ 編集する</Button>
          <Modal open={editing} onClose={() => setEditing(false)} title="お便りを編集">
            <EditForm letter={letter} onDone={(l) => { setLetter(l); setEditing(false); }} />
          </Modal>
        </>
      )}
      {letter.edits && letter.edits.length > 0 && (
        <details className="rounded-3xl border border-border bg-surface p-4 text-sm">
          <summary className="min-h-11 cursor-pointer font-bold">編集の履歴（{letter.edits.length}件）</summary>
          <ol className="mt-2 flex flex-col gap-3">
            {letter.edits.map((e) => (
              <li key={e.editedAt} className="rounded-2xl bg-field p-3">
                <p className="mb-1 text-xs text-muted">{fmt(e.editedAt)} に直す前の内容（{TYPE_LABEL[e.type]}）</p>
                <p className="break-words font-semibold">{e.title}</p>
                <p className="whitespace-pre-wrap break-words">{e.body}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
      {admin && !letter.hidden && (
        <div className="flex flex-col gap-2">
          {letter.resolvedAt ? (
            <ConfirmButton variant="ghost" label="解決を取り消す" confirmLabel="取り消す" busy={busy}
              message="未解決に戻します。相手のホームに出ている解決の通知も消えます。" onConfirm={() => act("unresolve")} />
          ) : (
            <ConfirmButton variant="primary" label="解決済みにする" confirmLabel="解決済みにする" busy={busy}
              message="解決済みにします。送った人のホームに通知が出ます。" onConfirm={() => act("resolve")} />
          )}
          <ConfirmButton label="非表示にする" confirmLabel="非表示にする" busy={busy}
            message="このお便りを一覧から隠します。相手の一覧からも消えます。データは残りますが、画面からは元に戻せません。" onConfirm={() => act("hide")} />
        </div>
      )}
    </div>
  );
}
