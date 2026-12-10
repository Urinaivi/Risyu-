/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, manualEntry, type Harness } from "./harness";
import { addDays, jstToday } from "@/lib/date";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });
const home = (u: "me" | "partner") => h.call(h[u], "GET", "/api/home");

describe("ホームのまとめ", () => {
  it("未ログインは401。空の状態でも表示に必要な値が揃う", async () => {
    expect((await h.call(h.me, "GET", "/api/home", undefined, { noCookie: true })).status).toBe(401);
    const r = await home("me");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      me: { nickname: "りな", role: "admin" }, canEditCycle: true,
      money: { net: 0, openCount: 0, partnerName: "かれ", items: [] },
      upcomingMemos: [], recentMemos: [],
      cycle: { status: "none", nextStart: null },
      wishes: { mine: { openCount: 0, top: [] }, partner: { openCount: 0, top: [] } },
      letters: { role: "admin", unread: 0, unseenResolutions: 0 },
    });
    expect((await home("partner")).body.canEditCycle).toBe(false);
  });

  it("次の予定は今日以降、最近の記録は過去のメモ（それぞれ近い順）", async () => {
    const t = jstToday();
    for (const [d, b] of [[addDays(t, 5), "未来5"], [t, "今日"], [addDays(t, 2), "未来2"], [addDays(t, -1), "昨日"], [addDays(t, -9), "9日前"], [addDays(t, -3), "3日前"], [addDays(t, -20), "20日前"]])
      await h.call(h.partner, "POST", "/api/memos", { date: d, body: b });
    const b = (await home("me")).body;
    expect(b.upcomingMemos.map((m: any) => m.body)).toEqual(["今日", "未来2", "未来5"]);
    expect(b.recentMemos.map((m: any) => m.body)).toEqual(["昨日", "3日前", "9日前"]);
    expect(b.upcomingMemos[0].createdByName).toBe("かれ");
  });

  it("お金：差引と未精算の内訳。どちらの画面からも同じ金額が反対の向きで見える", async () => {
    const c = await h.call(h.me, "POST", "/api/debts", { title: "ランチ", memo: "", entry: manualEntry({ debtorSide: "partner", totalPaid: 3000, amount: 1500 }) });
    expect(c.status).toBe(201);
    const a = (await home("me")).body.money, p = (await home("partner")).body.money;
    expect(a).toMatchObject({ net: 1500, owedToMe: 1500, iOwe: 0, openCount: 1 });
    expect(a.items[0]).toMatchObject({ title: "ランチ", remaining: 1500, debtorName: "かれ" });
    expect(p).toMatchObject({ net: -1500, owedToMe: 0, iOwe: 1500, partnerName: "りな" });
  });

  it("生理：記録が足りれば予測が出る。少量出血は影響しない。彼氏にも見える", async () => {
    for (const [s, e] of [["2026-08-13", "2026-08-17"], ["2026-09-10", "2026-09-14"], ["2026-10-08", "2026-10-12"], ["2026-11-05", "2026-11-09"]])
      await h.call(h.me, "POST", "/api/periods", { start: s, end: e });
    const before = (await home("partner")).body.cycle;
    expect(before).toMatchObject({ status: "normal", averagePeriod: 5, inProgressSince: null });
    await h.call(h.me, "POST", "/api/spotting", { date: "2026-11-20" });
    expect((await home("partner")).body.cycle).toEqual(before);
  });

  it("ほしいもの：未購入の件数と、ほしい度4以上だけを出す。価格の合計はどこにも含まれない", async () => {
    for (const [u, name, rating, price, purchased] of [
      ["me", "A", 5, 1000, false], ["me", "B", 4, 2000, false], ["me", "C", 3, 3000, false], ["me", "D", 5, 4000, true],
      ["partner", "E", 5, 5000, false],
    ] as const)
      await h.call(h[u], "POST", "/api/wishes", { name, rating, price, purchased, purchasedOn: purchased ? "2026-12-01" : null });
    const w = (await home("me")).body.wishes;
    expect(w.mine.openCount).toBe(3);
    expect(w.mine.top.map((i: any) => i.name)).toEqual(["A", "B"]);
    expect(w.partner).toMatchObject({ openCount: 1 });
    expect(w.partner.top.map((i: any) => i.name)).toEqual(["E"]);
    const text = JSON.stringify((await home("me")).body.wishes);
    expect(text).not.toMatch(/price|total|合計/i);
    // 彼氏から見た「あなた／相手」は入れ替わる
    expect((await home("partner")).body.wishes.mine.top.map((i: any) => i.name)).toEqual(["E"]);
  });

  it("お便りの通知：管理者は未読数、彼氏は解決の通知だけ", async () => {
    const id = (await h.call(h.partner, "POST", "/api/letters", { type: "other", title: "t", body: "b" })).body.letter.id;
    expect((await home("me")).body.letters).toMatchObject({ role: "admin", unread: 1 });
    expect((await home("partner")).body.letters).toMatchObject({ role: "member", unread: 0, unseenResolutions: 0 });
    await h.call(h.me, "POST", `/api/letters/${id}/resolve`, {});
    expect((await home("partner")).body.letters.unseenResolutions).toBe(1);
    await h.call(h.me, "POST", `/api/letters/${id}/unresolve`, {});
    expect((await home("partner")).body.letters.unseenResolutions).toBe(0); // 取り消すと通知も消える
  });
});
