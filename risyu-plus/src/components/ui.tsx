"use client";
import { useId, useState } from "react";
import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="w-full rounded-2xl border border-border bg-surface p-5 shadow-sm">
      {title && <h2 className="mb-3 text-base font-semibold text-primary">{title}</h2>}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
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
  "w-full rounded-xl border border-border bg-white px-3 py-3 text-base outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent-soft";

export function Button({ children, busy, variant = "primary", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-primary text-primary-text",
    ghost: "border border-border bg-surface text-text",
    danger: "bg-danger text-white",
  }[variant];
  return (
    <button {...rest} disabled={busy || rest.disabled}
      className={`min-h-12 w-full rounded-xl px-4 py-3 text-base font-semibold disabled:opacity-60 ${styles}`}>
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
      <h1 className="text-center text-2xl font-semibold text-primary">Risyu+</h1>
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
