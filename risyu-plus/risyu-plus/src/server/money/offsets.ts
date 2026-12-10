import { query, withTx, type Tx } from "../db";
import { ApiError } from "../errors";
import { planOffset, planReversal, type ReversibleAllocation } from "../../lib/offset-calc";
import { runMoneyOp, type OpResult } from "./service";

type Q = Tx["query"];

// ---------- 相殺の確認 ----------
type Candidate = {
  id: string; title: string; occurred_on: string; debtor_id: string; debtor_name: string; paid_by_name: string; remaining: number;
};

/** 未精算の記録を、古い順（発生日・登録日時・ID）で取得する */
async function loadCandidates(q: Q): Promise<Candidate[]> {
  return q<Candidate>(
    `select d.id, d.title, d.occurred_on::text as occurred_on, d.debtor_id, du.nickname as debtor_name,
            pu.nickname as paid_by_name, public.debt_remaining(d.id) as remaining
       from public.debts d
       join public.users du on du.id = d.debtor_id
       join public.users pu on pu.id = d.paid_by
      where d.deleted_at is null and public.debt_remaining(d.id) > 0
      order by d.occurred_on, d.created_at, d.id`,
  );
}

function buildPlan(cands: Candidate[], meId: string) {
  const x = cands.filter((c) => c.debtor_id === meId);
  const y = cands.filter((c) => c.debtor_id !== meId);
  const plan = planOffset(x.map((c) => ({ id: c.id, remaining: c.remaining })), y.map((c) => ({ id: c.id, remaining: c.remaining })));
  return { x, y, plan };
}

export type OffsetPreview = {
  version: number;
  possible: boolean;
  reason?: string;
  amount?: number;
  lines?: {
    debtId: string; title: string; occurredOn: string; debtorName: string; paidByName: string;
    remaining: number; allocate: number; after: number;
  }[];
  netBefore?: { debtorName: string; amount: number } | null;
  netAfter?: { debtorName: string; amount: number } | null;
};

export async function previewOffset(meId: string): Promise<OffsetPreview> {
  // 版番号と一覧を、同じ時点の状態から読む
  return withTx(async (tx) => {
    const [{ version }] = await tx.query<{ version: string }>(`select version::text from public.money_state`);
    const { x, y, plan } = buildPlan(await loadCandidates(tx.query), meId);
    if (!plan) {
      return {
        version: Number(version), possible: false,
        reason: "相殺できるのは、二人の双方に未精算の記録があるときだけです",
      };
    }
    const alloc = new Map([...plan.x, ...plan.y].map((a) => [a.id, a.amount]));
    const sum = (l: Candidate[]) => l.reduce((s, c) => s + c.remaining, 0);
    const [sx, sy] = [sum(x), sum(y)];
    const name = (l: Candidate[]) => l[0].debtor_name;
    const net = (a: number, b: number) =>
      a === b ? null : a > b ? { debtorName: name(x), amount: a - b } : { debtorName: name(y), amount: b - a };
    return {
      version: Number(version), possible: true, amount: plan.amount,
      lines: [...x, ...y].filter((c) => alloc.has(c.id)).map((c) => ({
        debtId: c.id, title: c.title, occurredOn: c.occurred_on, debtorName: c.debtor_name, paidByName: c.paid_by_name,
        remaining: c.remaining, allocate: alloc.get(c.id)!, after: c.remaining - alloc.get(c.id)!,
      })),
      netBefore: net(sx, sy),
      netAfter: net(sx - plan.amount, sy - plan.amount),
    };
  }, { repeatableRead: true });
}

// ---------- 相殺の実行 ----------
const STALE = "確認したあとに、お金の情報が変わりました。もう一度、内容を確認してください";

export async function executeOffset(
  me: string, idemKey: string, fingerprint: string, expectedVersion: number,
): Promise<OpResult> {
  return runMoneyOp(me, idemKey, fingerprint, async (tx) => {
    const [{ version }] = await tx.query<{ version: string }>(`select version::text from public.money_state`);
    if (Number(version) !== expectedVersion) throw new ApiError("conflict", STALE);
    const { plan } = buildPlan(await loadCandidates(tx.query), me);
    if (!plan) throw new ApiError("conflict", "相殺できる記録がありません");
    const [o] = await tx.query<{ id: string }>(
      `insert into public.offset_transactions (amount, executed_by) values ($1, $2) returning id`,
      [plan.amount, me],
    );
    let seq = 1;
    for (const a of [...plan.x, ...plan.y]) {
      await tx.query(`insert into public.offset_allocations (offset_id, debt_id, seq, amount) values ($1,$2,$3,$4)`, [o.id, a.id, seq++, a.amount]);
    }
    return { status: 201, body: { id: o.id, amount: plan.amount } };
  });
}

// ---------- 相殺の詳細・一覧 ----------
export type OffsetListItem = {
  id: string; amount: number; validAmount: number; status: "active" | "partial" | "reversed";
  executedAt: string; executedByName: string;
};

export async function listOffsets(): Promise<OffsetListItem[]> {
  const rows = await query<{ id: string; amount: number; valid: number; executed_at: Date; name: string }>(
    `select o.id, o.amount, o.executed_at, u.nickname as name,
            (select coalesce(sum(public.allocation_valid(a.id)), 0) / 2 from public.offset_allocations a where a.offset_id = o.id)::integer as valid
       from public.offset_transactions o join public.users u on u.id = o.executed_by
      order by o.executed_at desc, o.id`,
  );
  return rows.map((r) => ({
    id: r.id, amount: r.amount, validAmount: r.valid, executedAt: r.executed_at.toISOString(), executedByName: r.name,
    status: r.valid === r.amount ? "active" : r.valid === 0 ? "reversed" : "partial",
  }));
}

type AllocRow = {
  id: string; debt_id: string; seq: number; amount: number; valid: number; title: string; occurred_on: string;
  debtor_id: string; debtor_name: string; paid_by_name: string; remaining: number; deleted_at: Date | null;
};

async function loadAllocations(q: Q, offsetId: string): Promise<AllocRow[]> {
  return q<AllocRow>(
    `select a.id, a.debt_id, a.seq, a.amount, public.allocation_valid(a.id) as valid, d.title, d.occurred_on::text as occurred_on,
            d.debtor_id, du.nickname as debtor_name, pu.nickname as paid_by_name, public.debt_remaining(d.id) as remaining, d.deleted_at
       from public.offset_allocations a
       join public.debts d on d.id = a.debt_id
       join public.users du on du.id = d.debtor_id
       join public.users pu on pu.id = d.paid_by
      where a.offset_id = $1 order by a.seq`,
    [offsetId],
  );
}

export type OffsetDetail = {
  id: string; amount: number; validAmount: number; status: OffsetListItem["status"]; executedAt: string; executedByName: string;
  allocations: {
    allocationId: string; debtId: string; title: string; occurredOn: string; debtorName: string; paidByName: string;
    allocated: number; reversed: number; valid: number; remainingNow: number;
  }[];
  reversals: { id: string; amount: number; executedAt: string; executedByName: string; lines: { debtId: string; title: string; amount: number }[] }[];
};

export async function getOffset(id: string): Promise<OffsetDetail> {
  const o = await query<{ id: string; amount: number; executed_at: Date; name: string }>(
    `select o.id, o.amount, o.executed_at, u.nickname as name from public.offset_transactions o
       join public.users u on u.id = o.executed_by where o.id = $1`,
    [id],
  );
  if (!o[0]) throw new ApiError("not_found", "相殺が見つかりません");
  const allocs = await loadAllocations(query, id);
  const revs = await query<{ id: string; amount: number; executed_at: Date; name: string }>(
    `select r.id, r.amount, r.executed_at, u.nickname as name from public.offset_reversals r
       join public.users u on u.id = r.executed_by where r.offset_id = $1 order by r.executed_at, r.id`,
    [id],
  );
  const lines = await query<{ reversal_id: string; debt_id: string; title: string; amount: number }>(
    `select l.reversal_id, a.debt_id, d.title, l.amount
       from public.offset_reversal_lines l
       join public.offset_allocations a on a.id = l.allocation_id
       join public.debts d on d.id = a.debt_id
      where a.offset_id = $1 order by a.seq`,
    [id],
  );
  const valid = allocs.reduce((s, a) => s + a.valid, 0) / 2;
  return {
    id: o[0].id, amount: o[0].amount, validAmount: valid, executedAt: o[0].executed_at.toISOString(), executedByName: o[0].name,
    status: valid === o[0].amount ? "active" : valid === 0 ? "reversed" : "partial",
    allocations: allocs.map((a) => ({
      allocationId: a.id, debtId: a.debt_id, title: a.title, occurredOn: a.occurred_on, debtorName: a.debtor_name,
      paidByName: a.paid_by_name, allocated: a.amount, reversed: a.amount - a.valid, valid: a.valid, remainingNow: a.remaining,
    })),
    reversals: revs.map((r) => ({
      id: r.id, amount: r.amount, executedAt: r.executed_at.toISOString(), executedByName: r.name,
      lines: lines.filter((l) => l.reversal_id === r.id).map((l) => ({ debtId: l.debt_id, title: l.title, amount: l.amount })),
    })),
  };
}

// ---------- 取り消し ----------
function buildReversal(allocs: AllocRow[], debtId: string | null) {
  const debtors = [...new Set(allocs.map((a) => a.debtor_id))];
  const side = (d: string): ReversibleAllocation[] => allocs.filter((a) => a.debtor_id === d).map((a) => ({ id: a.id, seq: a.seq, valid: a.valid }));
  const own = side(debtors[0] ?? ""), other = side(debtors[1] ?? "");
  let target: string | null = null;
  if (debtId !== null) {
    const t = allocs.find((a) => a.debt_id === debtId);
    if (!t) throw new ApiError("not_found", "この相殺に含まれない記録です");
    target = t.id;
  }
  const plan = planReversal(own, other, target);
  if (!plan) throw new ApiError("conflict", "取り消せる金額がありません（すでに取り消されています）");
  return plan;
}

export type ReversalPreview = {
  version: number; amount: number;
  lines: { debtId: string; title: string; debtorName: string; amount: number; remainingBefore: number; remainingAfter: number }[];
};

export async function previewReversal(offsetId: string, debtId: string | null): Promise<ReversalPreview> {
  return withTx(async (tx) => {
    const [{ version }] = await tx.query<{ version: string }>(`select version::text from public.money_state`);
    const exists = await tx.query(`select 1 from public.offset_transactions where id = $1`, [offsetId]);
    if (!exists[0]) throw new ApiError("not_found", "相殺が見つかりません");
    const allocs = await loadAllocations(tx.query, offsetId);
    const plan = buildReversal(allocs, debtId);
    const byId = new Map(allocs.map((a) => [a.id, a]));
    return {
      version: Number(version), amount: plan.amount,
      lines: plan.lines.map((l) => {
        const a = byId.get(l.id)!;
        return { debtId: a.debt_id, title: a.title, debtorName: a.debtor_name, amount: l.amount, remainingBefore: a.remaining, remainingAfter: a.remaining + l.amount };
      }),
    };
  }, { repeatableRead: true });
}

export async function executeReversal(
  me: string, offsetId: string, debtId: string | null, idemKey: string, fingerprint: string, expectedVersion: number,
): Promise<OpResult> {
  return runMoneyOp(me, idemKey, fingerprint, async (tx) => {
    const [{ version }] = await tx.query<{ version: string }>(`select version::text from public.money_state`);
    if (Number(version) !== expectedVersion) throw new ApiError("conflict", STALE);
    const exists = await tx.query(`select 1 from public.offset_transactions where id = $1`, [offsetId]);
    if (!exists[0]) throw new ApiError("not_found", "相殺が見つかりません");
    const plan = buildReversal(await loadAllocations(tx.query, offsetId), debtId);
    const [r] = await tx.query<{ id: string }>(
      `insert into public.offset_reversals (offset_id, amount, executed_by) values ($1,$2,$3) returning id`,
      [offsetId, plan.amount, me],
    );
    for (const l of plan.lines) {
      await tx.query(`insert into public.offset_reversal_lines (reversal_id, allocation_id, amount) values ($1,$2,$3)`, [r.id, l.id, l.amount]);
    }
    return { status: 201, body: { id: r.id, amount: plan.amount } };
  });
}

// ---------- 記録ごとの相殺（詳細画面用） ----------
export async function offsetsOfDebt(debtId: string) {
  const rows = await query<{ offset_id: string; executed_at: Date; amount: number; valid: number }>(
    `select a.offset_id, o.executed_at, a.amount, public.allocation_valid(a.id) as valid
       from public.offset_allocations a join public.offset_transactions o on o.id = a.offset_id
      where a.debt_id = $1 order by o.executed_at, a.id`,
    [debtId],
  );
  return rows.map((r) => ({ offsetId: r.offset_id, executedAt: r.executed_at.toISOString(), allocated: r.amount, valid: r.valid }));
}
