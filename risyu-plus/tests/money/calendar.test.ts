/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const period = (u: "me" | "partner", start: string, end: string | null = null) =>
  h.call(h[u], "POST", "/api/periods", { start, end });

describe("メモ：2人とも操作でき、作成者が分かる", () => {
  let id = "";
  it("追加・作成者表示・彼氏も編集・削除できる", async () => {
    const a = await h.call(h.me, "POST", "/api/memos", { date: "2026-12-10", body: "映画を観る" });
    expect(a.status).toBe(201);
    id = a.body.memo.id;
    expect(a.body.memo.createdByName).toBe("りな");
    const b = await h.call(h.partner, "POST", "/api/memos", { date: "2026-12-10", body: "夕飯は外" });
    expect(b.body.memo.createdByName).toBe("かれ");
    const cal = await h.call(h.partner, "GET", "/api/calendar?month=2026-12");
    expect(cal.body.memos.filter((m: any) => m.date === "2026-12-10")).toHaveLength(2);
    const e = await h.call(h.partner, "PATCH", `/api/memos/${id}`, { body: "映画とカフェ", expectedVersion: 1 });
    expect(e.status).toBe(200);
    expect(e.body.memo.version).toBe(2);
    expect(e.body.memo.createdByName).toBe("りな"); // 編集しても作成者は変わらない
    expect((await h.call(h.partner, "PATCH", `/api/memos/${id}`, { body: "古い", expectedVersion: 1 })).status).toBe(409);
    expect((await h.call(h.partner, "DELETE", `/api/memos/${id}`)).status).toBe(200);
    expect((await h.call(h.me, "DELETE", `/api/memos/${id}`)).status).toBe(404);
  });
  it("100文字まで。101文字・空・不正日付・CSRFなしは拒否", async () => {
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "あ".repeat(100) })).status).toBe(201);
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "あ".repeat(101) })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "   " })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-02-30", body: "x" })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "x" }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "x" }, { noCookie: true })).status).toBe(401);
    // 絵文字は1文字として数える
    expect((await h.call(h.me, "POST", "/api/memos", { date: "2026-12-11", body: "💗".repeat(100) })).status).toBe(201);
  });
  it("DBでも100文字・空文字を拒否する", async () => {
    await expect(h.q(`insert into public.calendar_memos (memo_date, body, created_by) values ('2026-12-12', $1, $2)`, ["a".repeat(101), h.me.id])).rejects.toThrow();
    await expect(h.q(`insert into public.calendar_memos (memo_date, body, created_by) values ('2026-12-12', '  ', $1)`, [h.me.id])).rejects.toThrow();
  });
});

describe("生理の記録：管理者だけが変更、彼氏は閲覧のみ", () => {
  it("彼氏の変更はAPIで403、閲覧はできる", async () => {
    expect((await period("partner", "2026-10-01", "2026-10-05")).status).toBe(403);
    expect((await h.call(h.partner, "POST", "/api/spotting", { date: "2026-10-20" })).status).toBe(403);
    expect((await period("me", "2026-10-01", "2026-10-05")).status).toBe(201);
    const list = await h.call(h.partner, "GET", "/api/cycle");
    expect(list.status).toBe(200);
    expect(list.body.canEdit).toBe(false);
    expect(list.body.periods).toHaveLength(1);
    const id = list.body.periods[0].id;
    expect((await h.call(h.partner, "PATCH", `/api/periods/${id}`, { start: "2026-10-02", end: null, expectedVersion: 1 })).status).toBe(403);
    expect((await h.call(h.partner, "DELETE", `/api/periods/${id}`)).status).toBe(403);
    expect((await h.q("select count(*)::int c from public.period_records"))[0].c).toBe(1);
    expect((await h.call(h.me, "GET", "/api/cycle")).body.canEdit).toBe(true);
  });
  it("重なる期間は拒否（409）。同じ開始日も拒否", async () => {
    expect((await period("me", "2026-10-03", "2026-10-08")).status).toBe(409);
    expect((await period("me", "2026-10-01", "2026-10-02")).status).toBe(409);
    expect((await period("me", "2026-09-28", "2026-10-01")).status).toBe(409);
    expect((await period("me", "2026-10-06", "2026-10-09")).status).toBe(201);
    await h.call(h.me, "DELETE", `/api/periods/${(await h.q("select id from public.period_records where start_date='2026-10-06'"))[0].id}`);
  });
  it("終了日なしは最新の1件にだけ置ける（DBで保証）", async () => {
    expect((await period("me", "2026-11-01")).status).toBe(201);
    const late = await period("me", "2026-11-20");
    expect(late.status).toBe(409);
    expect(late.body.error.message).toContain("終了日");
    expect((await period("me", "2026-10-20", "2026-10-24")).status).toBe(201);
    // 終了日なしの記録より前の期間は入れられるが、開いた記録の後ろには入れられない
    expect((await period("me", "2026-11-03", "2026-11-04")).status).toBe(409);
  });
  it("入力の検証：終了<開始・未来・長すぎ・不正日付は400", async () => {
    expect((await period("me", "2026-09-10", "2026-09-05")).status).toBe(400);
    expect((await period("me", "2099-01-01")).status).toBe(400);
    expect((await period("me", "2026-08-01", "2026-09-15")).status).toBe(400);
    expect((await period("me", "2026-13-01")).status).toBe(400);
    await expect(h.q(`insert into public.period_records (start_date, end_date, created_by) values ('2026-05-10','2026-05-01',$1)`, [h.me.id])).rejects.toThrow();
  });
  it("編集は expectedVersion で衝突検知。削除は実削除", async () => {
    const row = (await h.q("select id from public.period_records where start_date='2026-11-01'"))[0];
    expect((await h.call(h.me, "PATCH", `/api/periods/${row.id}`, { start: "2026-11-01", end: "2026-11-05", expectedVersion: 1 })).status).toBe(200);
    expect((await h.call(h.me, "PATCH", `/api/periods/${row.id}`, { start: "2026-11-01", end: "2026-11-06", expectedVersion: 1 })).status).toBe(409);
    expect((await h.call(h.me, "DELETE", `/api/periods/${row.id}`)).status).toBe(200);
    expect((await h.q("select count(*)::int c from public.period_records where id=$1", [row.id]))[0].c).toBe(0);
    expect((await h.call(h.me, "DELETE", `/api/periods/${row.id}`)).status).toBe(404);
    expect((await h.call(h.me, "DELETE", `/api/periods/not-a-uuid`)).status).toBe(404);
  });
});

describe("不正出血・少量出血は予測に影響しない", () => {
  it("記録を足しても予測は変わらず、同じ日の重複は409", async () => {
    // 開始日 10/01, 10/20 のみ（2件→周期1つ→予測なし）
    const before = (await h.call(h.me, "GET", "/api/cycle")).body.cycle;
    expect(before.status).toBe("none");
    for (const d of ["2026-10-10", "2026-10-28", "2026-11-12"]) expect((await h.call(h.me, "POST", "/api/spotting", { date: d })).status).toBe(201);
    expect((await h.call(h.me, "POST", "/api/spotting", { date: "2026-11-12" })).status).toBe(409);
    const after = (await h.call(h.partner, "GET", "/api/cycle")).body;
    expect(after.cycle).toEqual(before);
    expect(after.spotting).toHaveLength(3);
    expect(after.cycle.nextStart).toBeNull();
    const id = after.spotting[0].id;
    expect((await h.call(h.partner, "DELETE", `/api/spotting/${id}`)).status).toBe(403);
    expect((await h.call(h.me, "DELETE", `/api/spotting/${id}`)).status).toBe(200);
  });
  it("記録が十分なら予測が出て、カレンダーAPIにも同じ内容が入る", async () => {
    for (const [s, e] of [["2026-07-01", "2026-07-05"], ["2026-07-29", "2026-08-02"], ["2026-08-26", "2026-08-30"], ["2026-09-23", "2026-09-27"]]) {
      expect((await period("me", s, e)).status).toBe(201);
    }
    const cyc = (await h.call(h.partner, "GET", "/api/cycle")).body;
    expect(cyc.cycle.status).not.toBe("none");
    expect(cyc.cycle.nextStart).toBeTruthy();
    const cal = (await h.call(h.partner, "GET", "/api/calendar?month=2026-10")).body;
    expect(cal.cycle.nextStart).toBe(cyc.cycle.nextStart);
    expect(cal.periods.some((p: any) => p.start === "2026-10-01")).toBe(true);
    expect(cyc.averagePeriod).toBe(5);
  });
  it("月の指定が不正なら400", async () => {
    expect((await h.call(h.me, "GET", "/api/calendar?month=2026-13")).status).toBe(400);
    expect((await h.call(h.me, "GET", "/api/calendar")).status).toBe(400);
    expect((await h.call(h.me, "GET", "/api/calendar?month=2026-12", undefined, { noCookie: true })).status).toBe(401);
  });
});

describe("DBの保護", () => {
  it("新しい3テーブルはRLS有効で、anon/authenticatedからは見えない", async () => {
    const r = await h.q(`select relname, relrowsecurity from pg_class where relname in ('calendar_memos','period_records','period_spotting_records')`);
    expect(r).toHaveLength(3);
    expect(r.every((x) => x.relrowsecurity)).toBe(true);
  });
});
