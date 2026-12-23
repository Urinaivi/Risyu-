"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ErrorText, Field, inputClass } from "@/components/ui";
import {
  GAS_LIMITS, calcGas, calcSplit, formatYen, parseTenths, tenthsToText,
} from "@/lib/money-calc";
import { callApi } from "@/lib/api-client";
import { nowTimeJst, todayJst, type Person } from "./use-money";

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

function CommonFields({ title, setTitle, memo, setMemo, date, setDate, time, setTime }: {
  title: string; setTitle: (v: string) => void; memo: string; setMemo: (v: string) => void; date: string; setDate: (v: string) => void;
  time: string; setTime: (v: string) => void;
}) {
  return (
    <>
      <Field label="項目名" hint="50文字以内">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={50} required className={inputClass} />
      </Field>
      <Field group label="日付と時刻">
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
          <input type="date" aria-label="日付" value={date} onChange={(e) => setDate(e.target.value)} required min="2000-01-01" max="2100-12-31" className={`${inputClass} min-w-0 max-w-full appearance-none !px-3 text-center text-sm`} />
          <input type="time" aria-label="時刻（時分）" value={time} onChange={(e) => setTime(e.target.value)} className={`${inputClass} min-w-0 max-w-full appearance-none !px-3 text-center text-sm`} />
        </div>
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
const isHalf = (total: number, amount: number) => amount === Math.floor(total / 2) || amount === Math.ceil(total / 2);

export function ManualForm({ me, partner, submitLabel, busy, error, onSubmit, initial }: Common) {
  const e = initial?.entry as { debtorSide?: Side; totalPaid?: number; amount?: number; occurredOn?: string; occurredTime?: string | null } | undefined;
  const wasSplit = e?.totalPaid !== undefined && e.amount !== undefined && e.totalPaid !== e.amount && isHalf(e.totalPaid, e.amount);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [time, setTime] = useState(initial ? (e?.occurredTime ?? "") : nowTimeJst());
  const [debtorSide, setDebtorSide] = useState<Side>(e?.debtorSide ?? "partner");
  const [split, setSplit] = useState(wasSplit);
  const [total, setTotal] = useState(wasSplit && e?.totalPaid !== undefined ? String(e.totalPaid) : "");
  const [amount, setAmount] = useState(!wasSplit && e?.amount !== undefined ? String(e.amount) : "");
  const [bearer, setBearer] = useState<"debtor" | "accountant">(wasSplit && e?.totalPaid !== undefined && e.totalPaid % 2 === 1 && e.amount === Math.ceil(e.totalPaid / 2) ? "debtor" : "accountant");
  const [localError, setLocalError] = useState<string | null>(null);

  const accountantSide: Side = debtorSide === "me" ? "partner" : "me";
  const t = toInt(total);
  // 割り勘のときの支払額は、割り勘する金額を入れた瞬間に自動で決まる（奇数の1円は、選んだ人が負担）
  const autoAmount = t !== null && t >= 1 ? (t % 2 === 0 ? t / 2 : bearer === "debtor" ? (t + 1) / 2 : (t - 1) / 2) : null;

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    let totalPaid: number; let pay: number;
    if (split) {
      if (t === null || t < 1) return setLocalError("割り勘する金額を1円以上の整数で入力してください");
      if (autoAmount === null || autoAmount < 1) return setLocalError("支払額が0円になるため登録できません");
      totalPaid = t; pay = autoAmount;
    } else {
      const a = toInt(amount);
      if (a === null || a < 1) return setLocalError("支払額を1円以上の整数で入力してください");
      pay = a;
      // 以前の記録で総額と支払額が違うものは、総額をそのまま残す
      totalPaid = initial && e?.totalPaid !== undefined && e.totalPaid >= a && !wasSplit ? e.totalPaid : a;
    }
    setLocalError(null);
    onSubmit({ title, memo, entry: { kind: "manual", occurredOn: date, occurredTime: time || null, debtorSide, totalPaid, amount: pay } });
  }

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate, time, setTime }} />
      <Field group label="支払う人（これからお金を払う人）" hint={`選んだ人の「未支払い」に追加されます。受け取る側は ${nameOf(accountantSide, me, partner)} です`}>
        <SidePicker name="debtorSide" value={debtorSide} onChange={setDebtorSide} me={me} partner={partner} />
      </Field>
      <label className="mb-4 flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-field px-4 text-sm font-semibold">
        割り勘にする
        <input type="checkbox" role="switch" name="split" checked={split} onChange={(ev) => setSplit(ev.target.checked)} className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-border transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-6 before:w-6 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-primary checked:before:translate-x-5" />
      </label>
      {split ? (
        <>
          <Field label="割り勘する金額（円）" hint="入力すると、すぐ半分の額が計算されます">
            <input name="total" inputMode="numeric" value={total} onChange={(ev) => setTotal(ev.target.value)} required className={inputClass} />
          </Field>
          <Field group label="端数（1円）を負担する人" hint="金額が奇数のとき、負担する人が1円多く出します">
            <SidePicker name="bearer" value={bearer === "debtor" ? debtorSide : accountantSide}
              onChange={(sd) => setBearer(sd === debtorSide ? "debtor" : "accountant")} me={me} partner={partner} />
          </Field>
          <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm" aria-live="polite">
            {autoAmount !== null
              ? <p>支払額：<strong>{formatYen(autoAmount)}</strong>（{nameOf(debtorSide, me, partner)} が払います）</p>
              : <p className="text-muted">金額を入力すると、ここに支払額が出ます。</p>}
          </div>
        </>
      ) : (
        <Field label="支払額（円）">
          <input name="amount" inputMode="numeric" value={amount} onChange={(ev) => setAmount(ev.target.value)} required className={inputClass} />
        </Field>
      )}
      <Button type="submit" busy={busy}>{submitLabel}</Button>
    </form>
  );
}

// ---------- ガソリン代 ----------
type Route = { id: string; name: string; distanceTenths: number };

/** 距離テンプレ：押すと距離が入る。追加・削除もここでできる（二人で共通） */
function RoutePicker({ distance, onPick }: { distance: string; onPick: (km: string) => void }) {
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await callApi<{ routes: Route[] }>("GET", "/api/gas-routes");
    if (r.ok) setRoutes(r.data.routes);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  async function add() {
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await callApi("POST", "/api/gas-routes", { name, distance: distance.trim() });
    setBusy(false);
    if (!r.ok) { setErr(r.message); return; }
    setName(""); setAdding(false); await load();
  }
  async function remove(rt: Route) {
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await callApi("DELETE", `/api/gas-routes/${rt.id}`);
    setBusy(false);
    if (!r.ok) setErr(r.message); else await load();
  }
  return (
    <div className="mb-4">
      <p className="mb-1 text-sm font-semibold">距離のテンプレ</p>
      {routes && routes.length === 0 && <p className="mb-2 text-xs text-muted">まだありません。距離を入力して「テンプレに追加」で登録できます。</p>}
      <ul className="mb-2 flex flex-col gap-2">
        {(routes ?? []).map((rt) => (
          <li key={rt.id} className="grid grid-cols-[1fr_auto] gap-2">
            <button type="button" onClick={() => onPick(tenthsToText(rt.distanceTenths))}
              className="min-h-11 rounded-xl border border-border bg-field px-3 text-left text-sm">
              {rt.name}（{tenthsToText(rt.distanceTenths)}km）
            </button>
            <button type="button" aria-label={`${rt.name}のテンプレを削除`} disabled={busy} onClick={() => void remove(rt)}
              className="min-h-11 min-w-11 rounded-xl border border-border bg-surface text-sm text-muted">削除</button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="flex flex-col gap-2 rounded-xl bg-accent-soft/50 p-3">
          <p className="text-xs text-muted">いま入力している距離（{distance.trim() || "未入力"}km）を、名前をつけて登録します。</p>
          <input aria-label="テンプレの名前" value={name} maxLength={30} placeholder="例：しゅと家⇔りな家往復" onChange={(e) => setName(e.target.value)} className={inputClass} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="ghost" onClick={() => { setAdding(false); setErr(null); }}>やめる</Button>
            <Button type="button" busy={busy} onClick={() => void add()}>登録する</Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="ghost" onClick={() => setAdding(true)}>＋ 今の距離をテンプレに追加</Button>
      )}
      <ErrorText message={err} />
    </div>
  );
}

export function GasForm({ me, partner, submitLabel, busy, error, onSubmit, initial, defaults }: Common & {
  defaults?: { distanceTenths: number; efficiencyTenths: number; priceTenths: number } | null;
}) {
  const e = initial?.entry as { accountantSide?: Side; bearer?: "accountant" | "other"; distance?: string; efficiency?: string; price?: string; occurredOn?: string; occurredTime?: string | null } | undefined;
  const [title, setTitle] = useState(initial?.title ?? "ガソリン代");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [time, setTime] = useState(initial ? (e?.occurredTime ?? "") : nowTimeJst());
  // 画面で選ぶのは「支払う人」。ガソリン代を払った会計者は、その相手
  const [debtorSide, setDebtorSide] = useState<Side>(e?.accountantSide ? (e.accountantSide === "me" ? "partner" : "me") : "partner");
  const [bearer, setBearer] = useState<"accountant" | "other">(e?.bearer ?? "accountant");
  const [distance, setDistance] = useState(e?.distance ?? (defaults ? tenthsToText(defaults.distanceTenths) : ""));
  const [efficiency, setEfficiency] = useState(e?.efficiency ?? (defaults ? tenthsToText(defaults.efficiencyTenths) : ""));
  const [price, setPrice] = useState(e?.price ?? (defaults ? tenthsToText(defaults.priceTenths) : ""));
  // 往復にチェックすると、入力した距離（片道）を2倍にして計算・登録する
  const [roundTrip, setRoundTrip] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const accountantSide: Side = debtorSide === "me" ? "partner" : "me";
  const d1 = parseTenths(distance, GAS_LIMITS.distanceKm);
  const d = d1 !== null && roundTrip ? (d1 * 2 <= GAS_LIMITS.distanceKm * 10 ? d1 * 2 : null) : d1;
  const f = parseTenths(efficiency, GAS_LIMITS.kmPerLiter);
  const p = parseTenths(price, GAS_LIMITS.yenPerLiter);
  const preview = useMemo(
    () => (d !== null && f !== null && p !== null ? calcGas({ distanceTenths: d, efficiencyTenths: f, priceTenths: p, bearer }) : null),
    [d, f, p, bearer],
  );

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (d === null) return setLocalError(`距離は0より大きく${GAS_LIMITS.distanceKm.toLocaleString("ja-JP")}以下、小数第1位までで入力してください`);
    if (f === null) return setLocalError(`燃費は0より大きく${GAS_LIMITS.kmPerLiter}以下、小数第1位までで入力してください`);
    if (p === null) return setLocalError(`単価は0より大きく${GAS_LIMITS.yenPerLiter.toLocaleString("ja-JP")}以下、小数第1位までで入力してください`);
    if (!preview || preview.repay < 1) return setLocalError("支払額が0円になるため登録できません");
    setLocalError(null);
    onSubmit({ title, memo, entry: { kind: "gas", occurredOn: date, occurredTime: time || null, accountantSide, bearer, distance: tenthsToText(d), efficiency: efficiency.trim(), price: price.trim() } });
  }

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate, time, setTime }} />
      <Field group label="支払う人（送迎してもらった人）" hint={`車の持ち主の ${nameOf(accountantSide, me, partner)} が給油代を立て替えていて、${nameOf(debtorSide, me, partner)} が自分の分を後から払います。受け取る人：${nameOf(accountantSide, me, partner)}`}>
        <SidePicker name="debtorSide" value={debtorSide} onChange={setDebtorSide} me={me} partner={partner} />
      </Field>
      <RoutePicker distance={distance} onPick={setDistance} />
      <Field label="距離（km）" hint="小数第1位まで"><input inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} required className={inputClass} /></Field>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={roundTrip} onChange={(e) => setRoundTrip(e.target.checked)} className="h-5 w-5" />
        往復（入力した距離を2倍にして計算）{roundTrip && d !== null ? <span className="text-muted">→ {tenthsToText(d)} km</span> : null}
      </label>
      <Field label="燃費（km/L）" hint="小数第1位まで"><input inputMode="decimal" value={efficiency} onChange={(e) => setEfficiency(e.target.value)} required className={inputClass} /></Field>
      <Field label="単価（円/L）" hint="小数第1位まで"><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required className={inputClass} /></Field>
      <Field group label="端数（1円）を負担する人" hint="総額が奇数のとき、負担する人が多く出します">
        <SidePicker name="bearer" value={bearer === "accountant" ? accountantSide : debtorSide} onChange={(sd) => setBearer(sd === accountantSide ? "accountant" : "other")} me={me} partner={partner} />
      </Field>
      <div className="mb-4 rounded-xl bg-accent-soft/50 p-3 text-sm" aria-live="polite">
        {preview ? (
          <>
            <p>使用量：{(preview.usageHundredths / 100).toFixed(2)} L</p>
            <p>総額：<strong>{formatYen(preview.total)}</strong></p>
            <p>支払う人：{nameOf(debtorSide, me, partner)} ／ 受け取る人：{nameOf(accountantSide, me, partner)}</p>
            <p>{nameOf(debtorSide, me, partner)} の支払額：<strong>{formatYen(preview.repay)}</strong></p>
            {preview.repay < 1 && <p className="text-danger">支払額が0円のため登録できません</p>}
          </>
        ) : <p className="text-muted">距離・燃費・単価を入力すると、ここに計算結果が出ます。</p>}
      </div>
      <Button type="submit" busy={busy}>{submitLabel}</Button>
    </form>
  );
}

// ---------- 割り勘 ----------
export function SplitForm({ me, partner, submitLabel, busy, error, onSubmit, initial }: Common) {
  const e = initial?.entry as { myAmount?: number; partnerAmount?: number; bearerSide?: Side; occurredOn?: string; occurredTime?: string | null } | undefined;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [date, setDate] = useState(e?.occurredOn ?? todayJst());
  const [time, setTime] = useState(e?.occurredTime ?? "");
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
    onSubmit({ title, memo, entry: { kind: "split", occurredOn: date, occurredTime: time || null, myAmount: a, partnerAmount: b, bearerSide } });
  }

  const who = (side: "A" | "B") => (side === "A" ? `${me.nickname}（あなた）` : partner.nickname);

  return (
    <form onSubmit={submit}>
      <ErrorText message={localError ?? error} />
      <CommonFields {...{ title, setTitle, memo, setMemo, date, setDate, time, setTime }} />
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
