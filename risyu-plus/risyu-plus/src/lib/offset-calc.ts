// 相殺と取り消しの計算（画面にもDBにも依存しない純粋な関数）。金額は整数の円。

export type OffsetItem = { id: string; remaining: number };
export type Allocation = { id: string; amount: number };

export type OffsetPlan = {
  /** 相殺額 M（双方の未精算残額の合計の小さい方） */
  amount: number;
  /** 一方の側（例：自分が返す記録）への割当 */
  x: Allocation[];
  /** もう一方の側への割当 */
  y: Allocation[];
};

function allocate(items: OffsetItem[], amount: number): Allocation[] {
  const out: Allocation[] = [];
  let left = amount;
  for (const it of items) {
    if (left <= 0) break;
    const a = Math.min(it.remaining, left);
    if (a > 0) {
      out.push({ id: it.id, amount: a });
      left -= a;
    }
  }
  return out;
}

/**
 * 相殺の割当。引数の記録は「古い順（発生日・登録日時・ID）」に並べて渡す。
 * 片方向しか未精算がなければ null（相殺できない）。
 */
export function planOffset(x: OffsetItem[], y: OffsetItem[]): OffsetPlan | null {
  const sx = x.reduce((s, i) => s + Math.max(i.remaining, 0), 0);
  const sy = y.reduce((s, i) => s + Math.max(i.remaining, 0), 0);
  const amount = Math.min(sx, sy);
  if (amount <= 0) return null;
  return { amount, x: allocate(x, amount), y: allocate(y, amount) };
}

export type ReversibleAllocation = {
  id: string;
  /** 割り当てた順（小さいほど先） */
  seq: number;
  /** 割当額のうち、まだ有効な額 */
  valid: number;
};

export type ReversalPlan = {
  /** 片側で戻す額 */
  amount: number;
  lines: Allocation[];
};

/**
 * 取り消しの割当。
 * ・target が null：その相殺で有効な額を、双方すべて戻す
 * ・target を指定：その記録の有効な割当を全額戻し、相手側は「後に割り当てた分」から同じ合計額を戻す
 * 相殺の整合が崩れている（双方の有効額が違う）場合は null。
 */
export function planReversal(
  own: ReversibleAllocation[],
  other: ReversibleAllocation[],
  target: string | null,
): ReversalPlan | null {
  const sum = (l: ReversibleAllocation[]) => l.reduce((s, a) => s + a.valid, 0);
  if (sum(own) !== sum(other)) return null;
  if (target === null) {
    const lines = [...own, ...other].filter((a) => a.valid > 0).map((a) => ({ id: a.id, amount: a.valid }));
    const amount = sum(own);
    return amount > 0 ? { amount, lines } : null;
  }
  const mine = [...own, ...other].find((a) => a.id === target);
  if (!mine || mine.valid <= 0) return null;
  const sameSide = own.some((a) => a.id === target) ? own : other;
  const opposite = sameSide === own ? other : own;
  const lines: Allocation[] = [{ id: mine.id, amount: mine.valid }];
  let left = mine.valid;
  for (const a of [...opposite].sort((p, q) => q.seq - p.seq)) {
    if (left <= 0) break;
    const take = Math.min(a.valid, left);
    if (take > 0) { lines.push({ id: a.id, amount: take }); left -= take; }
  }
  if (left !== 0) return null;
  return { amount: mine.valid, lines };
}
