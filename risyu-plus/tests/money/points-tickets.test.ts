/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { setPushSender, type PushMessage, type Sub } from "@/server/push/service";
import { adminSetClear } from "@/server/points/service";
import { bootstrap, type Harness } from "./harness";

let h: Harness; let ME: any;
const sent: { sub: Sub; msg: PushMessage }[] = [];
const EP = (w: string) => `https://web.push.apple.com/${w}`;
const today = jstToday();
beforeAll(async () => {
  h = await bootstrap();
  ME = { id: h.partner.id, nickname: "かれ", role: "member" }; // ポイカツの管理者（修正を行う人）
  setPushSender(async (sub, msg) => { sent.push({ sub, msg }); return "ok"; });
  for (const [u, w] of [["me", "admin"], ["partner", "kare"]] as const)
    await h.call(h[u], "POST", "/api/push/subscribe", { endpoint: EP(w), keys: { p256dh: "BPk-abc_123", auth: "au-th_1" } });
});
afterAll(async () => { setPushSender(null); await h.close(); });

const U = (u: "me" | "partner") => h[u];
const get = (u: "me" | "partner", p: string) => h.call(U(u), "GET", p);
const post = (u: "me" | "partner", p: string, b: unknown = {}) => h.call(U(u), "POST", p, b);
const bal = async (id: string) => Number((await h.q("select coalesce(sum(amount),0)::int s from public.points_ledger where user_id=$1", [id]))[0].s);
const catalog = async () => (await get("me", "/api/points/catalog")).body.items as any[];
const exch = async (u: "me" | "partner", item: any, extra: any = {}) =>
  post(u, "/api/points/tickets", { catalogId: item.id, expectedCost: item.cost, requestId: randomUUID(), ...extra });
const to = (w: string) => sent.filter((s) => s.sub.endpoint === EP(w));
const give = async (id: string, days: number) => { for (let i = 1; i <= days; i++) await adminSetClear(ME, id, addDays(today, -i), true); };

describe("ご褒美券マスタ", () => {
  it("最初に4種類が入る（必要ポイントの順）。未ログインは401", async () => {
    expect((await h.call(h.me, "GET", "/api/points/catalog", undefined, { noCookie: true })).status).toBe(401);
    const c = await catalog();
    expect(c.map((x) => [x.name, x.cost])).toEqual([["ご褒美券", 1000], ["スーパーご褒美券", 1500], ["ハイパーご褒美券", 3000], ["絶対王政権", 6000]]);
    expect(c[1].description).toContain("300円以内");
    expect(c[1].description).toContain("1時間");
    expect(c[3].description).toContain("1,500円以内");
    expect(await catalog()).toHaveLength(4); // 2回目に増えない
  });
  it("管理者が消しても、初期データは入れ直されない", async () => {
    const [x] = await h.q("insert into public.points_catalog (name, description, cost) values ('テスト券','説明',500) returning id");
    expect(await catalog()).toHaveLength(5);
    await h.q("update public.points_catalog set deleted_at = now() where id = $1", [x.id]);
    expect(await catalog()).toHaveLength(4);
    expect((await h.q("select count(*)::int c from public.points_catalog"))[0].c).toBe(5);
  });
});

describe("交換", () => {
  it("ポイントが足りないと交換できない（あと何ポイントか分かる）", async () => {
    const c = await catalog();
    const r = await exch("me", c[0]);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("あと1,000ポイント");
    expect((await get("me", "/api/points/tickets")).body).toEqual({ mine: [], used: [] });
  });
  it("交換するとポイントが減り、Myご褒美券に入る。履歴に消費が残る", async () => {
    await give(h.me.id, 8); // 100+110+...+170 = 1080
    expect(await bal(h.me.id)).toBe(1080);
    const c = await catalog();
    const r = await exch("me", c[0]);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ points: 80, ticket: { name: "ご褒美券", cost: 1000, status: "unused", request: null } });
    const led = (await get("me", "/api/points/ledger")).body.items[0];
    expect(led).toMatchObject({ kind: "spend", amount: -1000, balanceAfter: 80 });
    expect((await get("me", "/api/points/tickets")).body.mine).toHaveLength(1);
    expect((await get("partner", "/api/points/tickets")).body.mine).toHaveLength(0); // 相手の券は見えない
  });
  it("同じ交換を2回送っても1枚だけ（二重交換の防止）", async () => {
    await give(h.partner.id, 8);
    const c = await catalog(); const rid = randomUUID();
    const rs = await Promise.all([1, 2, 3].map(() => exch("partner", c[0], { requestId: rid })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 201, 201]);
    expect(new Set(rs.map((r) => r.body.ticket.id)).size).toBe(1);
    expect(await bal(h.partner.id)).toBe(80);
    expect((await h.q("select count(*)::int c from public.points_ledger where kind='spend' and user_id=$1", [h.partner.id]))[0].c).toBe(1);
    // 別のリクエストでもポイントが足りなければ交換できない（同時に2枚買って残高を割ることはできない）
    expect((await exch("partner", c[0])).status).toBe(409);
  });
  it("同時に別々の交換を送っても、残高を超えて交換できない", async () => {
    await give(h.me.id, 0);
    await h.q("insert into public.points_ledger (user_id, kind, amount, balance_after, note, created_by) values ($1,'refund',1920,2000,'テスト調整',$1)", [h.me.id]); // 残高を2,000に
    const c = await catalog();
    const rs = await Promise.all([1, 2, 3].map(() => exch("me", c[0]))); // 1,000×3 → 2枚まで
    expect(rs.filter((r) => r.status === 201)).toHaveLength(2);
    expect(await bal(h.me.id)).toBe(0);
    // 後片付け用に、いまの券は残す
  });
  it("必要ポイントが変わっていたら交換できない。消された券・不正な指定も不可", async () => {
    const c = await catalog();
    await h.q("insert into public.points_ledger (user_id, kind, amount, balance_after, note, created_by) values ($1,'refund',5000,5000,'テスト調整',$1)", [h.me.id]);
    expect((await exch("me", c[0], { expectedCost: 900 })).status).toBe(409);
    expect((await exch("me", { id: randomUUID(), cost: 10 })).status).toBe(409);
    expect((await exch("me", { id: "xx", cost: 10 })).status).toBe(404);
    expect((await post("me", "/api/points/tickets", { catalogId: c[0].id, expectedCost: "1000", requestId: randomUUID() })).status).toBe(400);
    expect((await h.call(h.me, "POST", "/api/points/tickets", { catalogId: c[0].id, expectedCost: 1000, requestId: randomUUID() }, { csrf: null })).status).toBe(403);
    await h.q("update public.points_catalog set released = false where id = $1", [c[3].id]);
    expect((await exch("me", c[3])).status).toBe(409); // 未公開
    await h.q("update public.points_catalog set released = true where id = $1", [c[3].id]);
  });
});

describe("使用申請と承認", () => {
  let tid = ""; let rid = "";
  it("使用希望日を決めて申請する。過去・不正な日付は不可。相手にだけ通知が飛ぶ", async () => {
    tid = (await get("me", "/api/points/tickets")).body.mine[0].id;
    for (const d of [addDays(today, -1), "2026-02-30", "abc", addDays(today, 400)])
      expect((await post("me", `/api/points/tickets/${tid}/request`, { desiredOn: d })).status, d).toBe(400);
    sent.length = 0;
    const r = await post("me", `/api/points/tickets/${tid}/request`, { desiredOn: addDays(today, 3) });
    expect(r.status).toBe(200);
    expect(r.body.ticket).toMatchObject({ status: "requested", request: { desiredOn: addDays(today, 3) } });
    expect(to("kare")).toHaveLength(1);
    expect(to("admin")).toHaveLength(0);
    expect(JSON.stringify(sent)).not.toMatch(/ご褒美券の名前|りな|1000/);
    expect((await post("me", `/api/points/tickets/${tid}/request`, { desiredOn: addDays(today, 4) })).status).toBe(409); // 二重申請
    expect((await post("partner", `/api/points/tickets/${tid}/request`, { desiredOn: today })).status).toBe(404); // 他人の券
  });
  it("申請された側のホームに、申請者・券名・内容・使用希望日・申請日時が出る", async () => {
    const home = (await get("partner", "/api/points/home")).body;
    expect(home.inbox.requests).toHaveLength(1);
    const q = home.inbox.requests[0];
    expect(q).toMatchObject({ ticketName: "ご褒美券", requesterName: "りな", desiredOn: addDays(today, 3) });
    expect(q.description).toContain("30分間");
    expect(new Date(q.requestedAt).getTime()).toBeGreaterThan(0);
    rid = q.id;
    expect((await get("partner", "/api/home")).body.points).toMatchObject({ requests: 1, notices: 0 }); // Risyu+のホームにも知らせが出る
    expect((await get("me", "/api/home")).body.points.requests).toBe(0);
    expect((await get("me", "/api/points/home")).body.inbox.requests).toHaveLength(0); // 自分の申請は、自分の承認待ちには出ない
  });
  it("申請者本人は承認できない。承認されるまで使用済みにならない", async () => {
    expect((await post("me", `/api/points/requests/${rid}/approve`)).status).toBe(403);
    expect((await get("me", "/api/points/tickets")).body.used).toHaveLength(0);
    expect((await post("me", `/api/points/tickets/${tid}/request`, { desiredOn: today })).status).toBe(409);
    expect((await post("partner", "/api/points/requests/xx/approve")).status).toBe(404);
    expect((await post("partner", `/api/points/requests/${randomUUID()}/approve`)).status).toBe(404);
  });
  it("申請された側が承認すると使用済みになり、申請者に通知とお知らせが出る", async () => {
    sent.length = 0;
    const r = await post("partner", `/api/points/requests/${rid}/approve`);
    expect(r.status).toBe(200);
    expect(r.body.ticket).toMatchObject({ status: "used", usedOn: addDays(today, 3) });
    expect(to("admin")).toHaveLength(1);
    expect(to("kare")).toHaveLength(0);
    const mine = (await get("me", "/api/points/tickets")).body;
    expect(mine.used.map((t: any) => t.id)).toEqual([tid]);
    expect(mine.mine.map((t: any) => t.id)).not.toContain(tid);
    const notices = (await get("me", "/api/points/home")).body.inbox.notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: "approved", ticketId: tid });
    expect(notices[0].message).toContain("かれさんが「ご褒美券」の使用を承認しました");
    expect((await get("me", `/api/points/tickets/${tid}`)).body.ticket.status).toBe("used"); // お知らせから券の内容が見られる
    expect((await get("partner", `/api/points/tickets/${tid}`)).status).toBe(404);
    expect((await post("me", `/api/points/notices/${notices[0].id}/read`)).status).toBe(200);
    expect((await get("me", "/api/points/home")).body.inbox.notices).toHaveLength(0);
    expect((await get("partner", "/api/points/home")).body.inbox.requests).toHaveLength(0);
  });
  it("二重承認・使用済みの再使用・使用済みの取り消し（ポイント返還）はできない", async () => {
    const before = await bal(h.me.id);
    expect((await post("partner", `/api/points/requests/${rid}/approve`)).status).toBe(409);
    expect((await post("me", `/api/points/tickets/${tid}/request`, { desiredOn: today })).status).toBe(409);
    const c = await post("me", `/api/points/tickets/${tid}/cancel`);
    expect(c.status).toBe(409);
    expect(c.body.error.message).toContain("使用済み");
    expect(await bal(h.me.id)).toBe(before);
    await expect(h.q("update public.points_tickets set status='unused', used_on=null, used_at=null where id=$1", [tid])).rejects.toThrow();
    await expect(h.q("update public.points_tickets set cost = 1 where id=$1", [tid])).rejects.toThrow();
    await expect(h.q("delete from public.points_tickets where id=$1", [tid])).rejects.toThrow();
    await expect(h.q("update public.points_ticket_requests set decided_by = requested_by where id=$1", [rid])).rejects.toThrow(); // 自分の申請を自分で承認した形にはできない
  });
});

describe("交換の取り消し", () => {
  it("未使用のチケットは、交換時に使った分を全額返して取り消せる。2回目は不可", async () => {
    const c = await catalog();
    const t = (await exch("me", c[1])).body.ticket; // 1,500
    const before = await bal(h.me.id);
    const r = await post("me", `/api/points/tickets/${t.id}/cancel`);
    expect(r.status).toBe(200);
    expect(r.body.points).toBe(before + 1500);
    expect((await get("me", "/api/points/ledger")).body.items[0]).toMatchObject({ kind: "refund", amount: 1500 });
    expect((await post("me", `/api/points/tickets/${t.id}/cancel`)).status).toBe(409);
    expect(await bal(h.me.id)).toBe(before + 1500);
    expect((await post("me", `/api/points/tickets/${t.id}/request`, { desiredOn: today })).status).toBe(409); // 取り消し済みは使えない
    expect((await get("me", "/api/points/tickets")).body.mine.map((x: any) => x.id)).not.toContain(t.id);
    await expect(h.q("insert into public.points_ledger (user_id, kind, amount, balance_after, note, created_by, ticket_id) values ($1,'refund',1500,0,'二重返還',$1,$2)", [h.me.id, t.id])).rejects.toThrow();
  });
  it("申請中のチケットを取り消すと、申請も解除され、承認はできなくなる。マスタの値段が変わっても、返すのは実際に払った分", async () => {
    const c = await catalog();
    const t = (await exch("me", c[0])).body.ticket;
    await post("me", `/api/points/tickets/${t.id}/request`, { desiredOn: today });
    const reqId = (await get("partner", "/api/points/home")).body.inbox.requests[0].id;
    await h.q("update public.points_catalog set cost = 2000 where id = $1", [c[0].id]);
    const before = await bal(h.me.id);
    expect((await post("me", `/api/points/tickets/${t.id}/cancel`)).status).toBe(200);
    expect(await bal(h.me.id)).toBe(before + 1000);
    expect((await get("partner", "/api/points/home")).body.inbox.requests).toHaveLength(0);
    expect((await post("partner", `/api/points/requests/${reqId}/approve`)).status).toBe(409);
    expect((await h.q("select status from public.points_tickets where id=$1", [t.id]))[0].status).toBe("cancelled");
    await h.q("update public.points_catalog set cost = 1000 where id = $1", [c[0].id]);
  });
  it("他人のチケットは取り消せない", async () => {
    const t = (await get("me", "/api/points/tickets")).body.mine[0] ?? (await exch("me", (await catalog())[0])).body.ticket;
    expect((await post("partner", `/api/points/tickets/${t.id}/cancel`)).status).toBe(404);
  });
  it("申請の取り下げで未使用に戻り、日付を選び直せる", async () => {
    const t = (await get("me", "/api/points/tickets")).body.mine[0];
    await post("me", `/api/points/tickets/${t.id}/request`, { desiredOn: addDays(today, 1) });
    const w = await post("me", `/api/points/tickets/${t.id}/withdraw`);
    expect(w.body.ticket).toMatchObject({ status: "unused", request: null });
    expect((await post("me", `/api/points/tickets/${t.id}/withdraw`)).status).toBe(409);
    expect((await post("me", `/api/points/tickets/${t.id}/request`, { desiredOn: addDays(today, 2) })).status).toBe(200);
  });
});

describe("券を消しても、交換済みのチケットは使える", () => {
  it("マスタを消す・書き換えても、交換時の名前・内容・ポイントが残り、そのまま使用できる", async () => {
    const c = await catalog();
    const t = (await exch("me", c[2])).body.ticket; // ハイパー 3,000
    await h.q("update public.points_catalog set deleted_at = now(), name = '変えた', cost = 1 where id = $1", [c[2].id]);
    expect((await catalog()).map((x) => x.name)).not.toContain("変えた");
    expect((await exch("me", { ...c[2], cost: 1 })).status).toBe(409); // 新規には交換できない
    const r = await post("me", `/api/points/tickets/${t.id}/request`, { desiredOn: addDays(today, 5) });
    expect(r.body.ticket).toMatchObject({ name: "ハイパーご褒美券", cost: 3000 });
    const reqId = (await get("partner", "/api/points/home")).body.inbox.requests.find((x: any) => x.ticketId === t.id).id;
    const a = await post("partner", `/api/points/requests/${reqId}/approve`);
    expect(a.body.ticket).toMatchObject({ status: "used", name: "ハイパーご褒美券", cost: 3000 });
  });
});

describe("ご褒美案の申請", () => {
  it("入力を検証して申請できる。申請者に完了のお知らせ、ポイカツ管理者にだけ通知が飛ぶ", async () => {
    for (const b of [{}, { name: "", description: "x" }, { name: "x", description: "" }, { name: "あ".repeat(31), description: "x" }, { name: "x", description: "あ".repeat(301) }, { name: "x", description: "y", amount: -1 }, { name: "x", description: "y", amount: 1.5 }, { name: "x", description: "y", amount: "abc" }])
      expect((await post("me", "/api/points/proposals", b)).status, JSON.stringify(b)).toBe(400);
    sent.length = 0;
    const r = await post("me", "/api/points/proposals", { name: " マッサージ券 ", description: "肩を15分もんでもらう", amount: 0 });
    expect(r.status).toBe(201);
    const row = (await h.q("select * from public.points_proposals"))[0];
    expect(row).toMatchObject({ proposer_id: h.me.id, name: "マッサージ券", status: "pending", amount: 0 });
    expect(to("kare")).toHaveLength(1); // ポイカツの管理者（しゅと）だけに通知
    expect(to("admin")).toHaveLength(0);
    const n = (await get("me", "/api/points/home")).body.inbox.notices;
    expect(n[0]).toMatchObject({ kind: "proposal_sent" });
    expect(n[0].message).toContain("マッサージ券");
    expect((await post("me", `/api/points/notices/${n[0].id}/read`)).status).toBe(200);
    expect((await post("partner", `/api/points/notices/${n[0].id}/read`)).status).toBe(200); // 他人のは何も起きない
    expect((await get("me", "/api/points/home")).body.inbox.notices.filter((x: any) => x.kind === "proposal_sent")).toHaveLength(0);
    expect((await h.q("select 1 from public.points_notices where read_at is not null and kind='proposal_sent'"))).toHaveLength(1);
  });
  it("ご褒美ポイカツの通知をオフにした人には、通知が飛ばない", async () => {
    await h.call(h.partner, "PATCH", "/api/push/prefs", { points: false });
    sent.length = 0;
    await post("me", "/api/points/proposals", { name: "別案", description: "説明" });
    expect(sent).toHaveLength(0);
    await h.call(h.partner, "PATCH", "/api/push/prefs", { points: true });
  });
});
