"use client";
import { useMemo, useState } from "react";
import { Button, ErrorText, Field, inputClass } from "@/components/ui";
import {
  GAS_LIMITS, calcGas, calcSplit, formatYen, parseTenths, tenthsToText,
} from "@/lib/money-calc";
import { todayJst, type Person } from "./use-money";

export type Side = "me" | "partner";
export type EntryBody = Record<string, unknown>;
export type FormValue = { title: string; memo: string; entry: EntryBody };

type Common = {
  me: Person;
  partner: Person;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (v: FormValue) => void;
  /** 編集時の初期値 */
  initial?: { title: string; memo: string; entry: EntryBody };
};

const nameOf = (side: Side, me: Person, partner: Person) => (side === "me" ? `${me.nickname}（あなた）` : partner.nickname);

function SidePicker({ name, value, onChange, me, partner, labels }: {
  name: string; value: Side; onChange: (s: Side) => void; me: Person; partner: Person; labels?: [string, string];
}) {
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup">
      {(["me", "partner"] as const).map((s, i) => (
        <label key={s} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border px-2 py-2 text-center text-sm ${value === s ? "border-accent-strong bg-accent-soft font-semibold" : "border-border bg-field"}`}>
          <input type="radio" name={name} value={s} checked={value === s} onChange={() => onChange(s)} className="sr-only" />
          {labels ? labels[i] : nameOf(s, me, partner)}
        </label>
      ))}
    </div>
  );
}

function CommonFields({ title, setTitle, memo, setMemo, date, setDate }: {
  title: string; setTitle: (v: string) => void; memo: string; setMemo: (v: string) => void; date: string; setDate: (v: string) => void;
}) {
  return (
    <>
      <Field label="項目名" hint="50文字以内">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={50} required className={inputClass} />
      </Field>
      <Field label="日付">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required min="2000-01-01" max="2100-12-31" className={inputClass} />
      </Field>
      <Field label="メモ（任意）" hint="200文字以内">
        <textarea value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} rows={2} className={inputClass} />
      </Field>
    </>
  );
}

const toInt = (s: string): number | null => {
  const t = s.trim().normalize("NFKC").replace(/,/g, "");
  return /^\d{1,10}$/.test(t) ? Number(t) : null;
};

// ---------- 手入力 ----------
export function ManualForm({ me, partner, submitLabel, busy, error, onSubmit, initial }: Common) {
  const e = initial?.entry as { debtorSide?: Side; totalPaid?: number; amount?: number; occurredOn?: string } | undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [debtorSide, setDebtorSide] = useState<Side>(e?.debtorSide ?? "partner");
  const [total, setTotal] = useState(e?.totalPaid !== undefined ? String(e.totalPaid) : "");
  const [amount, setAmount] = useState(e?.amount !== undefined ? String(e.amount) : "");
  const [halfBearer, setHalfBearer] = useState<"debtor" | "accountant">("accountant");
  const [localError, setLocalError] = useState<string | null>(null);

  const accountantSide: Side = debtorSide === "me" ? "partner" : "me";
  const t = toInt(total);

  function half() {
    if (t === null || t < 1) { setLocalError("先に支払総額を入力してください"); return; }
    setLocalError(null);
    const h = Math.floor(t / 2);
    // 端数を支払う人が負担するなら、支払う額は切り上げ
    setAmount(String(t % 2 === 0 ? h : halfBearer === "debtor" ? h + 1 : h));
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const a = toInt(amount);
    if (t === null || t < 1) return setLocalError("支払総額を1円以上の整数で入力してください");
    if (a === null || a < 1) return setLocalError("支払う額を1円以上の整数で入力してください");
    if (a > t) return setLocalError("支払う額は支払総額以下にしてください");
    setLocalError(null);
    onSubmit({ title, memo, entry: { kind: "manual", occurredOn: date, debtorSide, totalPaid: t, amount: a } });
  }

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate }} />
      <Field group label="支払う人（これからお金を払う人）" hint={`選んだ人の「未支払い」に追加されます。受け取る側（会計者）は ${nameOf(accountantSide, me, partner)} です`}>
        <SidePicker name="debtorSide" value={debtorSide} onChange={setDebtorSide} me={me} partner={partner} />
      </Field>
      <Field label="支払総額（円）">
        <input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} required className={inputClass} />
      </Field>
      <Field label="支払う額（円）" hint="総額のうち、支払う人が返す金額です">
        <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} required className={inputClass} />
      </Field>
      <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm">
        <p className="mb-2">総額を半分にする（奇数のときの端数）</p>
        <div className="mb-2 grid grid-cols-2 gap-2">
          {([["accountant", "会計者が負担"], ["debtor", "支払う人が負担"]] as const).map(([v, label]) => (
            <label key={v} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-center ${halfBearer === v ? "border-accent-strong bg-field font-semibold" : "border-border bg-field"}`}>
              <input type="radio" name="halfBearer" checked={halfBearer === v} onChange={() => setHalfBearer(v)} className="sr-only" />{label}
            </label>
          ))}
        </div>
        <Button type="button" variant="ghost" onClick={half}>半分にする</Button>
      </div>
      <Button type="submit" busy={busy}>{submitLabel}</Button>
    </form>
  );
}

// ---------- ガソリン代 ----------
export function GasForm({ me, partner, submitLabel, busy, error, onSubmit, initial, defaults }: Common & {
  defaults?: { distanceTenths: number; efficiencyTenths: number; priceTenths: number } | null;
}) {
  const e = initial?.entry as { accountantSide?: Side; bearer?: "accountant" | "other"; distance?: string; efficiency?: string; price?: string; occurredOn?: string } | undefined;
  const [title, setTitle] = useState(initial?.title ?? "ガソリン代");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [accountantSide, setAccountantSide] = useState<Side>(e?.accountantSide ?? "me");
  const [bearer, setBearer] = useState<"accountant" | "other">(e?.bearer ?? "accountant");
  const [distance, setDistance] = useState(e?.distance ?? (defaults ? tenthsToText(defaults.distanceTenths) : ""));
  const [efficiency, setEfficiency] = useState(e?.efficiency ?? (defaults ? tenthsToText(defaults.efficiencyTenths) : ""));
  const [price, setPrice] = useState(e?.price ?? (defaults ? tenthsToText(defaults.priceTenths) : ""));
  const [localError, setLocalError] = useState<string | null>(null);

  const d = parseTenths(distance, GAS_LIMITS.distanceKm);
  const f = parseTenths(efficiency, GAS_LIMITS.kmPerLiter);
  const p = parseTenths(price, GAS_LIMITS.yenPerLiter);
  const preview = useMemo(
    () => (d !== null && f !== null && p !== null ? calcGas({ distanceTenths: d, efficiencyTenths: f, priceTenths: p, bearer }) : null),
    [d, f, p, bearer],
  );
  const otherSide: Side = accountantSide === "me" ? "partner" : "me";

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (d === null) return setLocalError(`距離は0より大きく${GAS_LIMITS.distanceKm.toLocaleString("ja-JP")}以下、小数第1位までで入力してください`);
    if (f === null) return setLocalError(`燃費は0より大きく${GAS_LIMITS.kmPerLiter}以下、小数第1位までで入力してください`);
    if (p === null) return setLocalError(`単価は0より大きく${GAS_LIMITS.yenPerLiter.toLocaleString("ja-JP")}以下、小数第1位までで入力してください`);
    if (!preview || preview.repay < 1) return setLocalError("返す額が0円になるため登録できません");
    setLocalError(null);
    onSubmit({ title, memo, entry: { kind: "gas", occurredOn: date, accountantSide, bearer, distance: distance.trim(), efficiency: efficiency.trim(), price: price.trim() } });
  }

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate }} />
      <Field group label="会計者（ガソリン代を払った人）">
        <SidePicker name="accountantSide" value={accountantSide} onChange={setAccountantSide} me={me} partner={partner} />
      </Field>
      <Field label="距離（km）" hint="小数第1位まで"><input inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} required className={inputClass} /></Field>
      <Field label="燃費（km/L）" hint="小数第1位まで"><input inputMode="decimal" value={efficiency} onChange={(e) => setEfficiency(e.target.value)} required className={inputClass} /></Field>
      <Field label="単価（円/L）" hint="小数第1位まで"><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required className={inputClass} /></Field>
      <Field group label="端数（1円）を負担する人" hint="総額が奇数のとき、負担する人が多く出します">
        <SidePicker name="bearer" value={bearer === "accountant" ? "me" : "partner"} onChange={(s) => setBearer(s === "me" ? "accountant" : "other")} me={me} partner={partner}
          labels={[`会計者（${(accountantSide === "me" ? me : partner).nickname}）`, `もう一人（${(otherSide === "me" ? me : partner).nickname}）`]} />
      </Field>
      <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm" aria-live="polite">
        {preview ? (
          <>
            <p>使用量：{(preview.usageHundredths / 100).toFixed(2)} L</p>
            <p>総額：<strong>{formatYen(preview.total)}</strong></p>
            <p>{nameOf(otherSide, me, partner)} が {nameOf(accountantSide, me, partner)} に返す額：<strong>{formatYen(preview.repay)}</strong></p>
            {preview.repay < 1 && <p className="text-danger">返す額が0円のため登録できません</p>}
          </>
        ) : <p className="text-muted">距離・燃費・単価を入力すると、ここに計算結果が出ます。</p>}
      </div>
      <Button type="submit" busy={busy}>{submitLabel}</Button>
    </form>
  );
}

// ---------- 割り勘 ----------
export function SplitForm({ me, partner, submitLabel, busy, error, onSubmit, initial }: Common) {
  const e = initial?.entry as { myAmount?: number; partnerAmount?: number; bearerSide?: Side; occurredOn?: string } | undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [mine, setMine] = useState(e?.myAmount !== undefined ? String(e.myAmount) : "");
  const [theirs, setTheirs] = useState(e?.partnerAmount !== undefined ? String(e.partnerAmount) : "");
  const [bearerSide, setBearerSide] = useState<Side>(e?.bearerSide ?? "me");
  const [localError, setLocalError] = useState<string | null>(null);

  const a = toInt(mine || "0");
  const b = toInt(theirs || "0");
  const result = a !== null && b !== null && a + b > 0 ? calcSplit(a, b, bearerSide === "me" ? "A" : "B") : null;

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (a === null || b === null) return setLocalError("会計額は0円以上の整数で入力してください");
    if (a + b < 1) return setLocalError("会計額の合計は1円以上にしてください");
    if (result && !result.needed) return setLocalError("精算は不要です（負担額が同じため、記録は作りません）");
    setLocalError(null);
    onSubmit({ title, memo, entry: { kind: "split", occurredOn: date, myAmount: a, partnerAmount: b, bearerSide } });
  }

  const who = (side: "A" | "B") => (side === "A" ? `${me.nickname}（あなた）` : partner.nickname);

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate }} />
      <Field label={`${me.nickname}（あなた）の会計額（円）`} hint="あなたが払った合計。払っていなければ0">
        <input inputMode="numeric" value={mine} onChange={(e) => setMine(e.target.value)} className={inputClass} />
      </Field>
      <Field label={`${partner.nickname}の会計額（円）`} hint="相手が払った合計。払っていなければ0">
        <input inputMode="numeric" value={theirs} onChange={(e) => setTheirs(e.target.value)} className={inputClass} />
      </Field>
      <Field group label="端数（1円）を負担する人" hint="合計が奇数のとき、負担する人が多く出します">
        <SidePicker name="bearerSide" value={bearerSide} onChange={setBearerSide} me={me} partner={partner} />
      </Field>
      <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm" aria-live="polite">
        {result ? (
          <>
            <p>合計：{formatYen(result.total)}（負担額 {formatYen(result.shareA)} と {formatYen(result.shareB)}）</p>
            {result.needed
              ? <p><strong>{who(result.creditor === "A" ? "B" : "A")} が {who(result.creditor)} に {formatYen(result.amount)}</strong> 返します（会計者：{who(result.creditor)}）</p>
              : <p><strong>精算は不要です</strong></p>}
          </>
        ) : <p className="text-muted">会計額を入力すると、ここに計算結果が出ます。</p>}
      </div>
      <Button type="submit" busy={busy} disabled={result !== null && !result.needed}>{submitLabel}</Button>
    </form>
  );
}
