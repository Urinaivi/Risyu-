/* eslint-disable @next/next/no-img-element */
"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="w-full rounded-3xl border border-border bg-surface p-5 shadow-sm">
      {title && <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-primary"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" />{title}</h2>}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, group }: { label: ReactNode; hint?: string; children: ReactNode; group?: boolean }) {
  const id = useId();
  // ラジオボタンなど、複数の選択肢を含む欄は label で包まない（入れ子の label だと、押した選択肢が正しく選ばれない）
  if (group) {
    return (
      <div role="group" aria-labelledby={id} className="mb-4 block">
        <span id={id} className="mb-1 block text-sm font-medium">{label}</span>
        {children}
        {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      </div>
    );
  }
  return (
    <label className="mb-4 block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-2xl border border-border bg-field px-4 py-3 text-base outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent-soft";

export function Button({ children, busy, variant = "primary", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-primary text-primary-text",
    ghost: "border border-border bg-surface text-text shadow-none",
    danger: "bg-danger text-white",
  }[variant];
  return (
    <button {...rest} disabled={busy || rest.disabled}
      className={`min-h-12 w-full rounded-full px-5 py-3 text-base font-bold shadow-sm active:scale-[0.99] disabled:opacity-60 ${styles}`}>
      {busy ? "処理中…" : children}
    </button>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return <p role="alert" className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-danger">{message}</p>;
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-4 py-8">
      <h1 className="flex justify-center"><img src="/logo.png" alt="Risyu+" width={240} height={79} className="h-auto w-60 max-w-full object-contain" /></h1>
      {children}
    </main>
  );
}

/** 押すと確認が出る、2段階のボタン（重要な操作用） */
export function ConfirmButton({ label, message, confirmLabel, onConfirm, busy, variant = "danger" }: {
  label: string; message: string; confirmLabel: string; onConfirm: () => void; busy?: boolean; variant?: "primary" | "ghost" | "danger";
}) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" variant={variant === "danger" ? "ghost" : variant} onClick={() => setOpen(true)} busy={busy}>{label}</Button>;
  return (
    <div role="alertdialog" aria-label={label} className="rounded-xl border border-accent bg-accent-soft/60 p-3">
      <p className="mb-3 text-sm">{message}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>やめる</Button>
        <Button type="button" variant={variant} busy={busy} onClick={() => { setOpen(false); onConfirm(); }}>{confirmLabel}</Button>
      </div>
    </div>
  );
}

/** 画面の下からせり上がる（PCでは中央に出る）ウィンドウ。Esc・外側タップ・「閉じる」で閉じる */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={(e) => { if (e.target === ref.current) onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-b-none rounded-t-[2rem] border border-border bg-surface p-0 text-text shadow-md backdrop:bg-black/40 sm:inset-auto sm:m-auto sm:max-w-md sm:rounded-[2rem]">
      {open && (
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id={titleId} className="flex items-center gap-2 text-lg font-bold text-primary">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" />{title}
            </h2>
            <button type="button" onClick={onClose} aria-label="閉じる" className="flex h-11 min-w-11 items-center justify-center rounded-full bg-accent-soft px-3 text-sm font-bold">閉じる</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** メニューの1行。押すと、中身がモーダルで開く（開くたびに入力欄は空に戻る） */
export function MenuItem({ title, description, icon, badge, children }: { title: string; description?: string; icon: string; badge?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        className="flex min-h-16 w-full items-center gap-3 rounded-3xl border border-border bg-surface px-4 py-3 text-left shadow-sm active:scale-[0.99]">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xl">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{title}</span>
          {description && <span className="block truncate text-xs text-muted">{description}</span>}
        </span>
        {badge ? <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-text" aria-label={`${badge}件`}>{badge}</span> : null}
        <span aria-hidden="true" className="text-muted">›</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>{children}</Modal>
    </>
  );
}

/** メニューの1行（ほかの画面へ移動するリンク） */
export function MenuLink({ href, title, description, icon, badge }: { href: string; title: string; description?: string; icon: string; badge?: number }) {
  return (
    <Link href={href} className="flex min-h-16 w-full items-center gap-3 rounded-3xl border border-border bg-surface px-4 py-3 shadow-sm active:scale-[0.99]">
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xl">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{title}</span>
        {description && <span className="block truncate text-xs text-muted">{description}</span>}
      </span>
      {badge ? <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-text" aria-label={`${badge}件`}>{badge}</span> : null}
      <span aria-hidden="true" className="text-muted">›</span>
    </Link>
  );
}

/** 日付をえらぶ欄。自分たちのカレンダー画面で選ぶ（スマホの標準カレンダーの「リセット」が効かないことがあるため）。「リセット」で未設定に戻る */
export function DateField({ value, onChange, max, name }: { value: string; onChange: (v: string) => void; max?: string; name?: string }) {
  const [open, setOpen] = useState(false);
  const [ym, setYm] = useState(() => {
    const init = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    return { y: Number(init.slice(0, 4)), m: Number(init.slice(5, 7)) };
  });
  const pad = (n: number) => String(n).padStart(2, "0");
  const first = new Date(Date.UTC(ym.y, ym.m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const shift = (d: number) => setYm((c) => { const t = c.y * 12 + (c.m - 1) + d; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const label = value ? `${value.slice(0, 4)}年${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日` : "未設定";
  return (
    <>
      <input type="hidden" name={name} value={value} />
      <button type="button" onClick={() => { if (value) setYm({ y: Number(value.slice(0, 4)), m: Number(value.slice(5, 7)) }); setOpen(true); }}
        className={`${inputClass} flex min-h-11 items-center justify-between text-left`} aria-haspopup="dialog">
        <span className={value ? "" : "text-muted"}>{label}</span><span aria-hidden>📅</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="日付をえらぶ">
        <div className="flex items-center justify-between pb-2">
          <button type="button" aria-label="前の月" onClick={() => shift(-1)} className="min-h-11 min-w-11 rounded-full border border-border text-lg">‹</button>
          <p className="font-bold">{ym.y}年{ym.m}月</p>
          <button type="button" aria-label="次の月" onClick={() => shift(1)} className="min-h-11 min-w-11 rounded-full border border-border text-lg">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">{["日", "月", "火", "水", "木", "金", "土"].map((d) => <span key={d}>{d}</span>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (d === null) return <span key={i} />;
            const v = `${ym.y}-${pad(ym.m)}-${pad(d)}`;
            const off = !!max && v > max;
            return (
              <button key={i} type="button" disabled={off} onClick={() => { onChange(v); setOpen(false); }}
                className={`min-h-11 rounded-xl text-sm ${v === value ? "bg-accent font-bold text-white" : "bg-field"} ${off ? "opacity-30" : ""}`}>{d}</button>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button type="button" variant="ghost" onClick={() => { onChange(""); setOpen(false); }}>リセット</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>とじる</Button>
        </div>
      </Modal>
    </>
  );
}
