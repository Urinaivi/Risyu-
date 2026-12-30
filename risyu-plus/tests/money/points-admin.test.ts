/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, jstToday } from "@/lib/date";
import { setPushSender, type PushMessage, type Sub } from "@/server/push/service";
import { bootstrap, type Harness } from "./harness";

let h: Harness;
const sent: { sub: Sub; msg: PushMessage }[] = [];
const EP = (w: string) => `https://web.push.apple.com/${w}`;
const today = jstToday();
beforeAll(async () => {
  h = await bootstrap();
  setPushSender(async (sub, msg) => { sent.push({ sub, msg }); return "ok"; });
  for (const [u, w] of [["partner", "admin"], ["me", "kare"]] as const)
    await h.call(h[u], "POST", "/api/push/subscribe", { endpoint: EP(w), keys: { p256dh: "BPk-abc_123", auth: "au-th_1" } });
});
afterAll(async () => { setPushSender(null); await h.close(); });

const call = (u: "partner" | "me", m: string, p: string, b?: unknown) => h.call(h[u], m, p, b);
const bal = async (id: string) => Number((await h.q("select coalesce(sum(amount),0)::int s from public.points_ledger where user_id=$1", [id]))[0].s);
const item = { name: "肩もみ券", description: "肩を15分もみます", cost: 800, released: true };

describe("ポイカツ管理者（しゅと）だけが使える", () => {
  it("かれ（一般）は、すべての管理APIで403", async () => {
    const id = randomUUID();
    const rs = [
      await call("me", "GET", "/api/points/admin"),
      await call("me", "POST", "/api/points/admin/catalog", item),
      await call("me", "PUT", `/api/points/admin/catalog/${id}`, item),
      await call("me", "DELETE", `/api/points/admin/catalog/${id}`),
      await call("me", "POST", `/api/points/admin/proposals/${id}/approve`, { name: "a", description: "b", cost: 1 }),
      await call("me", "POST", `/api/points/admin/proposals/${id}/reject`, {}),
      await call("me", "GET", "/api/points/admin/clears"),
      await call("me", "POST", "/api/points/admin/clears", { userId: h.me.id, day: today, cleared: true }),
    ];
    expect(rs.map((r) => r.status)).toEqual(Array(8).fill(403));
  });
  it("未ログインは401、CSRFなしの書き込みは拒否", async () => {
    expect((await h.call(h.me, "GET", "/api/points/admin", undefined, { noCookie: true })).status).toBe(401);
    expect((await h.call(h.me, "POST", "/api/points/admin/catalog", item, { csrf: null })).status).toBeGreaterThanOrEqual(400);
  });
});

describe("ご褒美券の管理", () => {
  let created: any;
  it("追加・一覧（公開前も見える）・公開前は交換の候補に出ない", async () => {
    const r = await call("partner", "POST", "/api/points/admin/catalog", { ...item, released: false });
    expect(r.status).toBe(201);
    created = r.body.item;
    const ov = (await call("partner", "GET", "/api/points/admin")).body;
    expect(ov.catalog.map((c: any) => c.name)).toContain("肩もみ券");
    expect(ov.catalog.find((c: any) => c.id === created.id).released).toBe(false);
    expect((await call("me", "GET", "/api/points/catalog")).body.items.map((c: any) => c.name)).not.toContain("肩もみ券");
  });
  it("入力チェック（名前・内容・ポイント）", async () => {
    for (const bad of [{ name: "" }, { name: "あ".repeat(31) }, { description: "" }, { cost: 0 }, { cost: 1.5 }, { cost: 1_000_001 }, { released: "yes" }]) {
      expect((await call("partner", "POST", "/api/points/admin/catalog", { ...item, ...bad })).status).toBe(400);
    }
  });
  it("公開すると交換できる／変更できる／存在しないIDは404", async () => {
    const u = await call("partner", "PUT", `/api/points/admin/catalog/${created.id}`, { ...item, released: true });
    expect(u.status).toBe(200);
    expect((await call("me", "GET", "/api/points/catalog")).body.items.map((c: any) => c.name)).toContain("肩もみ券");
    expect((await call("partner", "PUT", `/api/points/admin/catalog/${randomUUID()}`, item)).status).toBe(404);
    expect((await call("partner", "PUT", "/api/points/admin/catalog/xyz", item)).status).toBe(404);
  });
  it("削除しても、交換済みのチケットは変わらない。削除済みは二重削除で404", async () => {
    await h.q("insert into public.points_ledger (user_id,kind,amount,balance_after,note,created_by) values ($1,'refund',2000,2000,'t',$2)", [h.me.id, h.partner.id]);
    const ex = await call("me", "POST", "/api/points/tickets", { catalogId: created.id, expectedCost: 800, requestId: randomUUID() });
    expect(ex.status).toBe(201);
    expect((await call("partner", "DELETE", `/api/points/admin/catalog/${created.id}`)).status).toBe(200);
    expect((await call("partner", "DELETE", `/api/points/admin/catalog/${created.id}`)).status).toBe(404);
    const mine = (await call("me", "GET", "/api/points/tickets")).body.mine;
    expect(mine.find((t: any) => t.name === "肩もみ券")).toMatchObject({ cost: 800, description: "肩を15分もみます" });
    expect((await call("me", "GET", "/api/points/catalog")).body.items.map((c: any) => c.name)).not.toContain("肩もみ券");
    // 取り消し（返還）も交換時のポイント
    const t = mine.find((x: any) => x.name === "肩もみ券");
    expect((await call("me", "POST", `/api/points/tickets/${t.id}/cancel`, {})).status).toBe(200);
    expect(await bal(h.me.id)).toBe(2000);
  });
});

describe("ご褒美案の承認", () => {
  let pid: string;
  it("案を出す→管理者に一覧で見える（出した人の名前つき）", async () => {
    expect((await call("me", "POST", "/api/points/proposals", { name: "お茶の時間", description: "ゆっくりお茶をする", amount: 500 })).status).toBeGreaterThanOrEqual(200);
    const p = (await call("partner", "GET", "/api/points/admin")).body.proposals.find((x: any) => x.name === "お茶の時間");
    expect(p).toMatchObject({ proposerName: "りな", status: "pending", amount: 500 });
    pid = p.id;
  });
  it("承認：ポイントを決めて公開中の券になり、案は承認済み。かれにプッシュ", async () => {
    sent.length = 0;
    expect((await call("partner", "POST", `/api/points/admin/proposals/${pid}/approve`, { name: "お茶の時間", description: "ゆっくりお茶をする", cost: 700 })).status).toBe(200);
    const items = (await call("me", "GET", "/api/points/catalog")).body.items;
    expect(items.find((c: any) => c.name === "お茶の時間")).toMatchObject({ cost: 700 });
    const row = (await h.q("select status, catalog_id, decided_by from public.points_proposals where id=$1", [pid]))[0];
    expect(row.status).toBe("approved"); expect(row.catalog_id).toBeTruthy(); expect(row.decided_by).toBe(h.partner.id);
    expect(sent.filter((s) => s.sub.endpoint === EP("kare"))).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain("お茶");
  });
  it("二重承認・承認後の却下は409／ポイント不正は400", async () => {
    expect((await call("partner", "POST", `/api/points/admin/proposals/${pid}/approve`, { name: "x", description: "y", cost: 700 })).status).toBe(409);
    expect((await call("partner", "POST", `/api/points/admin/proposals/${pid}/reject`, {})).status).toBe(409);
    expect((await call("partner", "POST", `/api/points/admin/proposals/${pid}/approve`, { name: "x", description: "y", cost: 0 })).status).toBe(400);
    expect((await h.q("select count(*)::int n from public.points_catalog where name='お茶の時間'"))[0].n).toBe(1);
  });
  it("却下：券は増えない。二重却下は409", async () => {
    await call("me", "POST", "/api/points/proposals", { name: "ムリな案", description: "むり", amount: null });
    const p = (await call("partner", "GET", "/api/points/admin")).body.proposals.find((x: any) => x.name === "ムリな案");
    expect((await call("partner", "POST", `/api/points/admin/proposals/${p.id}/reject`, {})).status).toBe(200);
    expect((await call("partner", "POST", `/api/points/admin/proposals/${p.id}/reject`, {})).status).toBe(409);
    expect((await call("me", "GET", "/api/points/catalog")).body.items.map((c: any) => c.name)).not.toContain("ムリな案");
  });
  it("同時に承認しても券は1つだけ", async () => {
    await call("me", "POST", "/api/points/proposals", { name: "同時案", description: "同時", amount: null });
    const p = (await call("partner", "GET", "/api/points/admin")).body.proposals.find((x: any) => x.name === "同時案");
    const rs = await Promise.all([1, 2, 3].map(() => call("partner", "POST", `/api/points/admin/proposals/${p.id}/approve`, { name: "同時案", description: "同時", cost: 100 })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await h.q("select count(*)::int n from public.points_catalog where name='同時案'"))[0].n).toBe(1);
  });
});

describe("クリア判定管理", () => {
  const set = (u: "partner", userId: string, day: string, cleared: boolean) => call(u, "POST", "/api/points/admin/clears", { userId, day, cleared });
  it("一覧：2人ぶん・35日・新しい日が上", async () => {
    const r = (await call("partner", "GET", "/api/points/admin/clears")).body;
    expect(r.users.map((u: any) => u.nickname)).toEqual(["りな", "かれ"]);
    expect(r.days).toHaveLength(35);
    expect(r.days[0].date).toBe(today); expect(r.days[34].date).toBe(addDays(today, -34));
  });
  it("過去のクリアを直すと、ポイントが自動で増減する（残高は直接変えられない）", async () => {
    const id = h.me.id; const b0 = await bal(id);
    const d1 = addDays(today, -3), d2 = addDays(today, -2);
    let r = await set("partner", id, d1, true);
    expect(r.status).toBe(200);
    expect(await bal(id)).toBe(b0 + 100);
    r = await set("partner", id, d2, true);
    expect(await bal(id)).toBe(b0 + 100 + 110);
    expect(r.body.days.find((d: any) => d.date === d2)).toMatchObject({ cleared: { [id]: true }, earned: { [id]: 110 } });
    // 同じ操作の繰り返しでは二重付与されない
    await set("partner", id, d2, true);
    expect(await bal(id)).toBe(b0 + 210);
    // 最初の日を取り消すと、2日目は連続が切れて100に戻る（差分だけ戻る）
    await set("partner", id, d1, false);
    expect(await bal(id)).toBe(b0 + 100);
    // 全部取り消すと元通り
    await set("partner", id, d2, false);
    expect(await bal(id)).toBe(b0);
    const kinds = (await h.q("select distinct kind from public.points_ledger where user_id=$1 and for_date in ($2,$3)", [id, d1, d2])).map((x: any) => x.kind).sort();
    expect(kinds).toEqual(["adjust", "earn"]);
  });
  it("自分（管理者）のぶんも直せて、マイナス残高も許す", async () => {
    const id = h.partner.id; const d = addDays(today, -10);
    expect((await set("partner", id, d, true)).status).toBe(200);
    await h.q("insert into public.points_ledger (user_id,kind,amount,balance_after,note,created_by) values ($1,'spend',-5000,0,'t',$1)", [id]);
    expect((await set("partner", id, d, false)).status).toBe(200);
    expect(await bal(id)).toBeLessThan(0);
  });
  it("未来の日・不正な日付・不正なユーザーは拒否", async () => {
    expect((await set("partner", h.me.id, addDays(today, 1), true)).status).toBe(400);
    expect((await set("partner", h.me.id, "2026-02-30", true)).status).toBe(400);
    expect((await set("partner", randomUUID(), today, true)).status).toBe(404);
    expect((await call("partner", "POST", "/api/points/admin/clears", { userId: h.me.id, day: today })).status).toBe(400);
  });
});
