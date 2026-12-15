import { createHash } from "node:crypto";
import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { calcGas, calcSplit, debtStatus, type DebtStatus } from "../../lib/money-calc";

// ---------- 入力の形（検証済みのもの） ----------
export type Side = "me" | "partner";
export type EntryInput =
  | { kind: "manual"; occurredOn: string; occurredTime?: string | null; debtorSide: Side; totalPaid: number; amount: number }
  | {
      kind: "gas";
      occurredOn: string;
      occurredTime?: string | null;
      accountantSide: Side;
      bearer: "accountant" | "other";
      distanceTenths: number;
      efficiencyTenths: number;
      priceTenths: number;
    }
  | { kind: "split"; occurredOn: string; occurredTime?: string | null; myAmount: number; partnerAmount: number; bearerSide: Side };

type Computed = {
  paidBy: string;
  debtorId: string;
  totalPaid: number;
  amount: number;
  occurredOn: string;
  occurredTime: string | null;
  source: "manual" | "gas" | "split";
  sourceDetail: Record<string, unknown>;
};

const MAX_YEN = 1_000_000_000;
const bad = (m: string) => new ApiError("bad_request", m);

/** 画面から送られた結果は信用せず、入力からサーバーで計算し直す */
export function computeEntry(e: EntryInput, meId: string, partnerId: string): Computed {
  const idOf = (s: Side) => (s === "me" ? meId : partnerId);
  const other = (s: Side) => idOf(s === "me" ? "partner" : "me");

  if (e.kind === "manual") {
    if (e.totalPaid < 1 || e.totalPaid > MAX_YEN) throw bad("支払総額は1円以上、10億円以下で入力してください");
    if (e.amount < 1) throw bad("支払う額は1円以上にしてください");
    if (e.amount > e.totalPaid) throw bad("支払う額は支払総額以下にしてください");
    return {
      debtorId: idOf(e.debtorSide), paidBy: other(e.debtorSide),
      totalPaid: e.totalPaid, amount: e.amount, occurredOn: e.occurredOn, occurredTime: e.occurredTime ?? null, source: "manual", sourceDetail: {},
    };
  }
  if (e.kind === "gas") {
    const g = calcGas(e);
    if (g.total > MAX_YEN) throw bad("ガソリン代の総額が大きすぎます。入力を確認してください");
    if (g.repay < 1) throw bad("返す額が0円になるため登録できません");
    return {
      paidBy: idOf(e.accountantSide), debtorId: other(e.accountantSide),
      totalPaid: g.total, amount: g.repay, occurredOn: e.occurredOn, occurredTime: e.occurredTime ?? null, source: "gas",
      sourceDetail: {
        distanceTenths: e.distanceTenths, efficiencyTenths: e.efficiencyTenths, priceTenths: e.priceTenths,
        bearer: e.bearer, usageHundredths: g.usageHundredths,
      },
    };
  }
  if (e.myAmount + e.partnerAmount < 1) throw bad("会計額の合計は1円以上にしてください");
  if (e.myAmount + e.partnerAmount > MAX_YEN) throw bad("会計額の合計は10億円以下にしてください");
  const r = calcSplit(e.myAmount, e.partnerAmount, e.bearerSide === "me" ? "A" : "B");
  if (!r.needed) throw bad("精算は不要です（負担額が同じため、記録は作りません）");
  const creditorSide: Side = r.creditor === "A" ? "me" : "partner";
  return {
    paidBy: idOf(creditorSide), debtorId: other(creditorSide),
    totalPaid: r.total, amount: r.amount, occurredOn: e.occurredOn, occurredTime: e.occurredTime ?? null, source: "split",
    sourceDetail: {
      amounts: { [meId]: e.myAmount, [partnerId]: e.partnerAmount },
      bearerId: idOf(e.bearerSide),
    },
  };
}

// ---------- 取得 ----------
export type DebtView = {
  id: string; title: string; paidBy: string; paidByName: string; debtorId: string; debtorName: string;
  totalPaid: number; amount: number; remaining: number; status: DebtStatus;
  occurredOn: string; occurredTime: string | null; memo: string; source: string; sourceDetail: Record<string, unknown>;
  version: number; createdBy: string; createdAt: string; deletedAt: string | null; hasHistory: boolean;
};
export type PaymentView = {
  id: string; amount: number; paidOn: string; memo: string; createdBy: string; createdByName: string;
  createdAt: string; voidedAt: string | null; voidedByName: string | null;
};

type DebtRow = {
  id: string; title: string; paid_by: string; paid_by_name: string; debtor_id: string; debtor_name: string;
  total_paid: number; amount: number; remaining: number; occurred_on: string; occurred_time: string | null; memo: string; source: string;
  source_detail: Record<string, unknown>; version: number; created_by: string; created_at: Date;
  deleted_at: Date | null; has_history: boolean;
};

const DEBT_SELECT = `
  select d.id, d.title, d.paid_by, pu.nickname as paid_by_name, d.debtor_id, du.nickname as debtor_name,
         d.total_paid, d.amount, public.debt_remaining(d.id) as remaining, d.occurred_on::text as occurred_on, to_char(d.occurred_time, 'HH24:MI') as occurred_time,
         d.memo, d.source, d.source_detail, d.version, d.created_by, d.created_at, d.deleted_at,
         public.debt_has_history(d.id) as has_history
    from public.debts d
    join public.users pu on pu.id = d.paid_by
    join public.users du on du.id = d.debtor_id`;

function toDebtView(r: DebtRow): DebtView {
  return {
    id: r.id, title: r.title, paidBy: r.paid_by, paidByName: r.paid_by_name, debtorId: r.debtor_id,
    debtorName: r.debtor_name, totalPaid: r.total_paid, amount: r.amount, remaining: r.remaining,
    status: debtStatus(r.amount, r.remaining), occurredOn: r.occurred_on, occurredTime: r.occurred_time, memo: r.memo, source: r.source,
    sourceDetail: r.source_detail, version: r.version, createdBy: r.created_by,
    createdAt: r.created_at.toISOString(), deletedAt: r.deleted_at ? r.deleted_at.toISOString() : null,
    hasHistory: r.has_history,
  };
}

export type ListView = "open" | "settled" | "deleted";
const LIST_LIMIT = 500;

export async function listDebts(view: ListView): Promise<{ debts: DebtView[]; truncated: boolean }> {
  const where =
    view === "deleted" ? "d.deleted_at is not null"
    : view === "settled" ? "d.deleted_at is null and public.debt_remaining(d.id) = 0"
    : "d.deleted_at is null and public.debt_remaining(d.id) > 0";
  const rows = await query<DebtRow>(
    `${DEBT_SELECT} where ${where} order by d.occurred_on desc, d.occurred_time desc nulls last, d.created_at desc, d.id limit ${LIST_LIMIT + 1}`,
  );
  return { debts: rows.slice(0, LIST_LIMIT).map(toDebtView), truncated: rows.length > LIST_LIMIT };
}

export type Summary = { owedToMe: number; iOwe: number; net: number; version: number; partnerExists: boolean; partnerName: string | null };

/** 差引額：有効な記録の残額から、毎回計算する */
export async function getSummary(meId: string): Promise<Summary> {
  const rows = await query<{ owed_to_me: string; i_owe: string; version: string; partner_name: string | null }>(
    `select coalesce(sum(public.debt_remaining(d.id)) filter (where d.paid_by = $1), 0)::text as owed_to_me,
            coalesce(sum(public.debt_remaining(d.id)) filter (where d.debtor_id = $1), 0)::text as i_owe,
            (select version from public.money_state)::text as version,
            (select nickname from public.users where id <> $1 limit 1) as partner_name
       from public.debts d where d.deleted_at is null`,
    [meId],
  );
  const r = rows[0];
  const owedToMe = Number(r.owed_to_me), iOwe = Number(r.i_owe);
  return { owedToMe, iOwe, net: owedToMe - iOwe, version: Number(r.version), partnerExists: r.partner_name !== null, partnerName: r.partner_name };
}

export async function getDebt(id: string): Promise<{ debt: DebtView; payments: PaymentView[] }> {
  const rows = await query<DebtRow>(`${DEBT_SELECT} where d.id = $1`, [id]);
  if (!rows[0]) throw new ApiError("not_found", "記録が見つかりません");
  const pays = await query<{
    id: string; amount: number; paid_on: string; memo: string; created_by: string; created_by_name: string;
    created_at: Date; voided_at: Date | null; voided_by_name: string | null;
  }>(
    `select p.id, p.amount, p.paid_on::text as paid_on, p.memo, p.created_by, cu.nickname as created_by_name,
            p.created_at, p.voided_at, vu.nickname as voided_by_name
       from public.payments p
       join public.users cu on cu.id = p.created_by
       left join public.users vu on vu.id = p.voided_by
      where p.debt_id = $1 order by p.created_at, p.id`,
    [id],
  );
  return {
    debt: toDebtView(rows[0]),
    payments: pays.map((p) => ({
      id: p.id, amount: p.amount, paidOn: p.paid_on, memo: p.memo, createdBy: p.created_by,
      createdByName: p.created_by_name, createdAt: p.created_at.toISOString(),
      voidedAt: p.voided_at ? p.voided_at.toISOString() : null, voidedByName: p.voided_by_name,
    })),
  };
}

export async function getPartner(meId: string): Promise<{ id: string; nickname: string } | null> {
  const rows = await query<{ id: string; nickname: string }>(`select id, nickname from public.users where id <> $1 limit 1`, [meId]);
  return rows[0] ?? null;
}

async function partnerOf(meId: string): Promise<string> {
  const rows = await query<{ id: string }>(`select id from public.users where id <> $1 limit 1`, [meId]);
  if (!rows[0]) throw new ApiError("conflict", "相手がまだ登録されていないため、記録できません");
  return rows[0].id;
}

// ---------- 書き込み共通：同じロック＋識別キー ----------
export type OpResult = { status: number; body: Record<string, unknown>; replayed?: boolean };

/**
 * お金の書き込みは、すべて同じロックを取って1件ずつ処理する。
 * 同じ識別キーの再送には、最初の結果をそのまま返す（二重登録しない）。
 */
export async function runMoneyOp(
  userId: string,
  idemKey: string | null,
  requestFingerprint: string,
  fn: (tx: Tx) => Promise<OpResult>,
): Promise<OpResult> {
  const hash = createHash("sha256").update(requestFingerprint).digest("hex");
  return withTx(async (tx) => {
    await tx.query(`select version from public.money_state for update`);
    if (idemKey) {
      const prev = await tx.query<{ request_hash: string; status: number; result: Record<string, unknown> }>(
        `select request_hash, status, result from public.idempotency_keys where user_id = $1 and key = $2`,
        [userId, idemKey],
      );
      if (prev[0]) {
        if (prev[0].request_hash !== hash)
          throw new ApiError("conflict", "同じ識別キーで、別の内容が送信されました。画面を読み込み直してください");
        return { status: prev[0].status, body: prev[0].result, replayed: true };
      }
    }
    const res = await fn(tx);
    await tx.query(`update public.money_state set version = version + 1`);
    if (idemKey) {
      await tx.query(
        `insert into public.idempotency_keys (user_id, key, request_hash, status, result) values ($1,$2,$3,$4,$5)`,
        [userId, idemKey, hash, res.status, JSON.stringify(res.body)],
      );
      await tx.query(`delete from public.idempotency_keys where created_at < now() - interval '3 days'`);
    }
    return res;
  });
}

// ---------- 記録の登録・編集・削除 ----------
export async function createDebt(
  me: string, idemKey: string | null, fingerprint: string,
  input: { title: string; memo: string; entry: EntryInput },
): Promise<OpResult> {
  const partner = await partnerOf(me);
  const c = computeEntry(input.entry, me, partner);
  return runMoneyOp(me, idemKey, fingerprint, async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      `insert into public.debts (title, paid_by, debtor_id, total_paid, amount, occurred_on, occurred_time, memo, source, source_detail, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [input.title, c.paidBy, c.debtorId, c.totalPaid, c.amount, c.occurredOn, c.occurredTime, input.memo, c.source, JSON.stringify(c.sourceDetail), me],
    );
    if (input.entry.kind === "gas") {
      await tx.query(
        `insert into public.gas_calculation_settings (id, distance_tenths, efficiency_tenths, price_tenths, updated_by)
         values (true,$1,$2,$3,$4)
         on conflict (id) do update set distance_tenths = excluded.distance_tenths,
           efficiency_tenths = excluded.efficiency_tenths, price_tenths = excluded.price_tenths,
           updated_by = excluded.updated_by, updated_at = now()`,
        [input.entry.distanceTenths, input.entry.efficiencyTenths, input.entry.priceTenths, me],
      );
    }
    return { status: 201, body: { id: row.id } };
  });
}

export async function updateDebt(
  me: string, id: string,
  input: { expectedVersion: number; title: string; memo: string; entry?: EntryInput },
): Promise<OpResult> {
  const partner = await partnerOf(me);
  const computed = input.entry ? computeEntry(input.entry, me, partner) : null;
  return runMoneyOp(me, null, "", async (tx) => {
    const cur = await tx.query<{ version: number; deleted_at: Date | null; source: string; has_history: boolean }>(
      `select version, deleted_at, source, public.debt_has_history(id) as has_history from public.debts where id = $1 for update`,
      [id],
    );
    if (!cur[0]) throw new ApiError("not_found", "記録が見つかりません");
    if (cur[0].deleted_at) throw new ApiError("conflict", "削除済みの記録は編集できません");
    if (cur[0].version !== input.expectedVersion)
      throw new ApiError("conflict", "ほかの操作で記録が変更されました。読み込み直してからやり直してください");
    if (computed) {
      if (cur[0].has_history)
        throw new ApiError("conflict", "返済や相殺の履歴があるため、項目名とメモ以外は変更できません。先に履歴を取り消してください");
      if (computed.source !== cur[0].source) throw bad("記録の種類は変更できません");
      await tx.query(
        `update public.debts set title=$2, memo=$3, paid_by=$4, debtor_id=$5, total_paid=$6, amount=$7,
                occurred_on=$8, source_detail=$9, occurred_time=$10 where id=$1`,
        [id, input.title, input.memo, computed.paidBy, computed.debtorId, computed.totalPaid, computed.amount,
         computed.occurredOn, JSON.stringify(computed.sourceDetail), computed.occurredTime],
      );
      if (input.entry?.kind === "gas") {
        await tx.query(
          `insert into public.gas_calculation_settings (id, distance_tenths, efficiency_tenths, price_tenths, updated_by)
           values (true,$1,$2,$3,$4)
           on conflict (id) do update set distance_tenths = excluded.distance_tenths,
             efficiency_tenths = excluded.efficiency_tenths, price_tenths = excluded.price_tenths,
             updated_by = excluded.updated_by, updated_at = now()`,
          [input.entry.distanceTenths, input.entry.efficiencyTenths, input.entry.priceTenths, me],
        );
      }
    } else {
      await tx.query(`update public.debts set title=$2, memo=$3 where id=$1`, [id, input.title, input.memo]);
    }
    return { status: 200, body: { ok: true } };
  });
}

export async function deleteDebt(me: string, id: string): Promise<OpResult> {
  return runMoneyOp(me, null, "", async (tx) => {
    const cur = await tx.query<{ deleted_at: Date | null; has_history: boolean }>(
      `select deleted_at, public.debt_has_history(id) as has_history from public.debts where id = $1 for update`,
      [id],
    );
    if (!cur[0]) throw new ApiError("not_found", "記録が見つかりません");
    if (cur[0].deleted_at) return { status: 200, body: { ok: true } }; // すでに非表示（何度送っても同じ結果）
    if (cur[0].has_history)
      throw new ApiError("conflict", "返済や相殺の履歴があるため削除できません。先に履歴を取り消してください");
    await tx.query(`update public.debts set deleted_at = now(), deleted_by = $2 where id = $1`, [id, me]);
    return { status: 200, body: { ok: true } };
  });
}

// ---------- 返済 ----------
export async function addPayment(
  me: string, debtId: string, idemKey: string, fingerprint: string,
  input: { full: boolean; amount?: number; paidOn: string; memo: string },
): Promise<OpResult> {
  return runMoneyOp(me, idemKey, fingerprint, async (tx) => {
    const cur = await tx.query<{ deleted_at: Date | null; remaining: number }>(
      `select deleted_at, public.debt_remaining(id) as remaining from public.debts where id = $1 for update`,
      [debtId],
    );
    if (!cur[0]) throw new ApiError("not_found", "記録が見つかりません");
    if (cur[0].deleted_at) throw new ApiError("conflict", "削除済みの記録には返済を登録できません");
    const remaining = cur[0].remaining;
    if (remaining <= 0) throw new ApiError("conflict", "この記録はすでに精算済みです");
    const amount = input.full ? remaining : (input.amount ?? 0);
    if (amount < 1) throw bad("返済額は1円以上にしてください");
    if (amount > remaining) throw new ApiError("conflict", `返済額が残額（${remaining.toLocaleString("ja-JP")}円）を超えています`);
    const [row] = await tx.query<{ id: string }>(
      `insert into public.payments (debt_id, amount, paid_on, memo, created_by) values ($1,$2,$3,$4,$5) returning id`,
      [debtId, amount, input.paidOn, input.memo, me],
    );
    return { status: 201, body: { id: row.id, amount, remaining: remaining - amount } };
  });
}

export async function voidPayment(me: string, paymentId: string, idemKey: string, fingerprint: string): Promise<OpResult> {
  return runMoneyOp(me, idemKey, fingerprint, async (tx) => {
    const cur = await tx.query<{ debt_id: string; voided_at: Date | null }>(
      `select debt_id, voided_at from public.payments where id = $1 for update`,
      [paymentId],
    );
    if (!cur[0]) throw new ApiError("not_found", "返済が見つかりません");
    if (cur[0].voided_at) throw new ApiError("conflict", "この返済はすでに取り消されています");
    await tx.query(`update public.payments set voided_at = now(), voided_by = $2 where id = $1`, [paymentId, me]);
    const [r] = await tx.query<{ remaining: number }>(`select public.debt_remaining($1) as remaining`, [cur[0].debt_id]);
    return { status: 200, body: { ok: true, remaining: r.remaining } };
  });
}

// ---------- ガソリンの前回値 ----------
export type GasSettings = { distanceTenths: number; efficiencyTenths: number; priceTenths: number } | null;

export async function getGasSettings(): Promise<GasSettings> {
  const rows = await query<{ distance_tenths: number; efficiency_tenths: number; price_tenths: number }>(
    `select distance_tenths, efficiency_tenths, price_tenths from public.gas_calculation_settings`,
  );
  return rows[0]
    ? { distanceTenths: rows[0].distance_tenths, efficiencyTenths: rows[0].efficiency_tenths, priceTenths: rows[0].price_tenths }
    : null;
}

export async function putGasSettings(me: string, s: NonNullable<GasSettings>): Promise<void> {
  await query(
    `insert into public.gas_calculation_settings (id, distance_tenths, efficiency_tenths, price_tenths, updated_by)
     values (true,$1,$2,$3,$4)
     on conflict (id) do update set distance_tenths = excluded.distance_tenths,
       efficiency_tenths = excluded.efficiency_tenths, price_tenths = excluded.price_tenths,
       updated_by = excluded.updated_by, updated_at = now()`,
    [s.distanceTenths, s.efficiencyTenths, s.priceTenths, me],
  );
}
