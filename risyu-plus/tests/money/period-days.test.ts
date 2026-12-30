import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const put = (u: "me" | "partner", b: object) => h.call(h[u], "PUT", "/api/period-days", b);
const ranges = async () => (await h.call(h.me, "GET", "/api/calendar?month=2026-01")).body;

describe("生理の記録（一日ごと）", () => {
  it("スイッチON→詳細保存、彼氏は操作できない、未来日はだめ、値の範囲", async () => {
    expect((await put("me", { date: "2026-01-05", on: true, flow: "heavy", irritability: 80, symptoms: ["headache"] })).status).toBe(200);
    expect((await put("partner", { date: "2026-01-06", on: true })).status).toBe(403);
    expect((await put("me", { date: "2999-01-01", on: true })).status).toBe(400);
    expect((await put("me", { date: "2026-01-05", on: true, irritability: 101 })).status).toBe(400);
    expect((await put("me", { date: "2026-01-05", on: true, symptoms: ["x"] })).status).toBe(400);
  });
  it("連続する日は1つの期間にまとまり、真ん中をOFFにすると分かれる", async () => {
    await put("me", { date: "2026-01-06", on: true });
    await put("me", { date: "2026-01-07", on: true });
    let b = await ranges();
    expect(b.periods.filter((p: { start: string }) => p.start.startsWith("2026-01"))).toHaveLength(1);
    expect((await put("me", { date: "2026-01-06", on: false })).status).toBe(200);
    b = await ranges();
    expect(b.periods.filter((p: { start: string }) => p.start.startsWith("2026-01"))).toHaveLength(2);
  });
});
