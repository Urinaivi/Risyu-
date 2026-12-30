import { describe, expect, it } from "vitest";
import { planOffset, planReversal } from "@/lib/offset-calc";

const it_ = (id: string, remaining: number) => ({ id, remaining });

describe("相殺の割当（設計書の例）", () => {
  it("3,500円 対 1,200円と800円：相殺額2,000円、3,500円の記録に1,500円残る", () => {
    const p = planOffset([it_("big", 3500)], [it_("a", 1200), it_("b", 800)])!;
    expect(p.amount).toBe(2000);
    expect(p.x).toEqual([{ id: "big", amount: 2000 }]);
    expect(p.y).toEqual([{ id: "a", amount: 1200 }, { id: "b", amount: 800 }]);
  });
  it("古い順に割り当てる（先頭から埋めて、最後だけ一部）", () => {
    const p = planOffset([it_("o1", 500), it_("o2", 500), it_("o3", 500)], [it_("n1", 700)])!;
    expect(p.amount).toBe(700);
    expect(p.x).toEqual([{ id: "o1", amount: 500 }, { id: "o2", amount: 200 }]);
  });
  it("残額0の記録は飛ばし、片方向しかなければ相殺できない", () => {
    expect(planOffset([it_("a", 0)], [it_("b", 100)])).toBeNull();
    expect(planOffset([], [it_("b", 100)])).toBeNull();
    expect(planOffset([it_("a", 100)], [])).toBeNull();
    expect(planOffset([it_("z", 0), it_("a", 100)], [it_("b", 40)])!.x).toEqual([{ id: "a", amount: 40 }]);
  });
});

describe("取り消しの割当", () => {
  // 相殺：big(2000) 対 a(1200)・b(800)
  const own = [{ id: "big", seq: 1, valid: 2000 }];
  const other = [{ id: "a", seq: 2, valid: 1200 }, { id: "b", seq: 3, valid: 800 }];
  it("800円の記録を選ぶと、その記録を全額戻し、相手側からも同じ800円を戻す", () => {
    const r = planReversal(own, other, "b")!;
    expect(r.amount).toBe(800);
    expect(r.lines).toEqual([{ id: "b", amount: 800 }, { id: "big", amount: 800 }]);
  });
  it("相手側は後に割り当てた分から戻す（big を選ぶと 2000 を、b → a の順に戻す）", () => {
    const r = planReversal(own, other, "big")!;
    expect(r.amount).toBe(2000);
    expect(r.lines).toEqual([{ id: "big", amount: 2000 }, { id: "b", amount: 800 }, { id: "a", amount: 1200 }]);
    const r2 = planReversal(other, own, "a")!; // 逆側から選んでも同じ規則
    expect(r2.lines).toEqual([{ id: "a", amount: 1200 }, { id: "big", amount: 1200 }]);
  });
  it("全体の取り消しは、有効な額を双方すべて戻す", () => {
    const r = planReversal(own, other, null)!;
    expect(r.amount).toBe(2000);
    expect(r.lines.reduce((s, l) => s + l.amount, 0)).toBe(4000);
  });
  it("すでに戻した記録・存在しない記録・整合が崩れた状態は null", () => {
    expect(planReversal([{ id: "x", seq: 1, valid: 0 }], [{ id: "y", seq: 2, valid: 0 }], "x")).toBeNull();
    expect(planReversal(own, other, "nope")).toBeNull();
    expect(planReversal(own, [{ id: "a", seq: 2, valid: 1 }], "a")).toBeNull();
    expect(planReversal([{ id: "x", seq: 1, valid: 0 }], [{ id: "y", seq: 2, valid: 0 }], null)).toBeNull();
  });
  it("一部だけ戻した後の再取り消しでも、合計が双方で一致する（総当たり）", () => {
    // 乱数ではなく、小さい全組み合わせ
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) {
      const total = a + b + c;
      const o = [{ id: "o", seq: 1, valid: total }];
      const n = [{ id: "n1", seq: 2, valid: a }, { id: "n2", seq: 3, valid: b }, { id: "n3", seq: 4, valid: c }];
      for (const t of ["o", "n1", "n2", "n3"]) {
        const r = planReversal(o, n, t)!;
        const mine = t === "o" ? total : n.find((x) => x.id === t)!.valid;
        expect(r.amount).toBe(mine);
        const side = (ids: string[]) => r.lines.filter((l) => ids.includes(l.id)).reduce((s, l) => s + l.amount, 0);
        expect(side(["o"])).toBe(side(["n1", "n2", "n3"]));
      }
    }
  });
});
