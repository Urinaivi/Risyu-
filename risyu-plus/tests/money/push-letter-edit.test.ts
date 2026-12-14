/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as auth from "@/server/api/auth";
import { isAllowedPushEndpoint, resetVapidCache, setPushSender, type PushMessage, type Sub } from "@/server/push/service";
import { bootstrap, manualEntry, PW_MEMBER, type Harness } from "./harness";

let h: Harness;
const sent: { sub: Sub; msg: PushMessage }[] = [];
beforeAll(async () => {
  h = await bootstrap();
  setPushSender(async (sub, msg) => {
    sent.push({ sub, msg });
    return sub.endpoint.includes("gone") ? "gone" : "ok";
  });
});
afterAll(async () => { setPushSender(null); await h.close(); });
beforeEach(() => { sent.length = 0; });

const EP = (who: string, extra = "") => `https://web.push.apple.com/${who}${extra}`;
const sub = (u: "me" | "partner", endpoint: string) =>
  h.call(h[u], "POST", "/api/push/subscribe", { endpoint, keys: { p256dh: "BPk-abc_123", auth: "au-th_1" } });
const to = (ep: string) => sent.filter((s) => s.sub.endpoint === ep);

describe("通知の登録", () => {
  it("鍵は最初に自動で作られ、秘密鍵は暗号化されて保存される", async () => {
    const r = await h.call(h.me, "GET", "/api/push/config");
    expect(r.status).toBe(200);
    expect(r.body.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(r.body).toMatchObject({ prefs: { letters: true, money: true, login: true, points: true }, devices: 0 });
    const row = (await h.q("select * from public.push_config"))[0];
    expect(row.public_key).toBe(r.body.publicKey);
    expect(row.private_key_enc).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect((await h.call(h.partner, "GET", "/api/push/config")).body.publicKey).toBe(r.body.publicKey); // 1組だけ
    expect((await h.call(h.me, "GET", "/api/push/config", undefined, { noCookie: true })).status).toBe(401);
  });
  it("届け先は、決まった配信サービスのURLだけ（SSRF対策）", async () => {
    for (const ok of ["https://web.push.apple.com/x", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/x", "https://wns2-par02p.notify.windows.com/x"])
      expect(isAllowedPushEndpoint(ok), ok).toBe(true);
    for (const ng of ["http://web.push.apple.com/x", "https://evil.example.com/x", "https://web.push.apple.com.evil.com/x", "https://127.0.0.1/x", "https://web.push.apple.com:8443/x", "https://a@web.push.apple.com/x", "https://169.254.169.254/latest", "not a url"])
      expect(isAllowedPushEndpoint(ng), ng).toBe(false);
    expect((await sub("partner", "https://evil.example.com/x")).status).toBe(400);
    expect((await h.call(h.partner, "POST", "/api/push/subscribe", { endpoint: EP("a"), keys: { p256dh: "<script>", auth: "x" } })).status).toBe(400);
    expect((await h.call(h.partner, "POST", "/api/push/subscribe", { endpoint: EP("a"), keys: { p256dh: "AAAA", auth: "x" } }, { csrf: null })).status).toBe(403);
  });
  it("登録・同じ端末の再登録・解除。他人の登録は解除できない", async () => {
    expect((await sub("me", EP("admin1"))).status).toBe(200);
    expect((await sub("me", EP("admin1"))).status).toBe(200); // 何度でも同じ
    expect((await sub("partner", EP("kare1"))).status).toBe(200);
    expect((await h.call(h.me, "GET", "/api/push/config")).body.devices).toBe(1);
    await h.call(h.me, "POST", "/api/push/unsubscribe", { endpoint: EP("kare1") }); // 相手のは消えない
    expect((await h.q("select 1 from public.push_subscriptions where endpoint=$1", [EP("kare1")]))).toHaveLength(1);
    // 端末は1人10台まで（古いものから消える）
    for (let i = 0; i < 12; i++) await sub("partner", EP("many" + i));
    expect((await h.q("select count(*)::int c from public.push_subscriptions where user_id=$1", [h.partner.id]))[0].c).toBe(10);
  });
  it("テスト通知：自分の端末にだけ送る。登録がなければ409", async () => {
    const r = await h.call(h.me, "POST", "/api/push/test", {});
    expect(r.status).toBe(200);
    expect(sent.map((s) => s.sub.endpoint)).toEqual([EP("admin1")]);
    await h.q("delete from public.push_subscriptions where user_id=$1", [h.me.id]);
    expect((await h.call(h.me, "POST", "/api/push/test", {})).status).toBe(409);
    await sub("me", EP("admin1"));
  });
  it("APP_SECRETが変わって鍵が読めなくなったら、鍵を作り直して古い登録を消す", async () => {
    const old = (await h.call(h.me, "GET", "/api/push/config")).body.publicKey;
    const keep = process.env.APP_SECRET;
    process.env.APP_SECRET = "another-secret-".padEnd(40, "y");
    resetVapidCache();
    const r = await h.call(h.me, "GET", "/api/push/config");
    expect(r.body.publicKey).not.toBe(old);
    expect(r.body.devices).toBe(0);
    process.env.APP_SECRET = keep;
    resetVapidCache();
    // 元に戻すと、その鍵は読めない → また作り直し（落ちない）
    expect((await h.call(h.me, "GET", "/api/push/config")).status).toBe(200);
    await sub("me", EP("admin1")); await sub("partner", EP("kare1"));
  });
});

describe("通知の種類ごとの設定", () => {
  it("受け取る・受け取らないを、自分の分だけ切り替えられる", async () => {
    const r = await h.call(h.partner, "PATCH", "/api/push/prefs", { money: false });
    expect(r.body.prefs).toEqual({ letters: true, money: false, login: true, points: true });
    expect((await h.call(h.me, "GET", "/api/push/config")).body.prefs.money).toBe(true);
    expect((await h.call(h.partner, "PATCH", "/api/push/prefs", { money: "no" })).status).toBe(400);
    await h.call(h.partner, "PATCH", "/api/push/prefs", { money: true });
  });
});

describe("お便りの編集", () => {
  let id = "";
  const edit = (u: "me" | "partner", i: string, o: Record<string, unknown> = {}) =>
    h.call(h[u], "PATCH", `/api/letters/${i}`, { type: "request", title: "直した題名", body: "直した本文", ...o });
  it("送信者は、解決前なら編集できる。履歴が残り、編集済みになる", async () => {
    id = (await h.call(h.partner, "POST", "/api/letters", { type: "error", title: "元の題名", body: "元の本文" })).body.letter.id;
    await h.call(h.me, "POST", `/api/letters/${id}/read`, {}); // 管理者が確認済みにする
    sent.length = 0;
    const r = await edit("partner", id);
    expect(r.status).toBe(200);
    expect(r.body.letter).toMatchObject({ type: "request", title: "直した題名", body: "直した本文", readAt: null });
    expect(r.body.letter.editedAt).toBeTruthy();
    expect(r.body.letter.edits).toMatchObject([{ type: "error", title: "元の題名", body: "元の本文" }]);
    await edit("partner", id, { title: "2回目", body: "2回目の本文" });
    const d = (await h.call(h.me, "GET", `/api/letters/${id}`)).body.letter; // 管理者にも履歴が見える
    expect(d.edits.map((e: any) => e.title)).toEqual(["直した題名", "元の題名"]); // 新しい順
    expect((await h.q("select count(*)::int c from public.letter_edits where letter_id=$1", [id]))[0].c).toBe(2);
  });
  it("入力は検証され、変更がなければ400", async () => {
    for (const o of [{ type: "x" }, { title: " " }, { body: "" }, { body: "あ".repeat(1001) }])
      expect((await edit("partner", id, o)).status, JSON.stringify(o)).toBe(400);
    expect((await edit("partner", id, { title: "2回目", body: "2回目の本文" })).status).toBe(400);
    expect((await h.call(h.partner, "PATCH", `/api/letters/${id}`, { type: "request", title: "a", body: "b" }, { csrf: null })).status).toBe(403);
  });
  it("送信者以外は編集できない（管理者も不可）。見えないお便りは404", async () => {
    expect((await edit("me", id)).status).toBe(403);
    const adminLetter = (await h.call(h.me, "POST", "/api/letters", { type: "other", title: "管理者", body: "管理者の" })).body.letter.id;
    expect((await edit("partner", adminLetter)).status).toBe(404);
    expect((await edit("partner", "nope")).status).toBe(404);
  });
  it("解決済みは編集できない。解決を取り消せば、また編集できる", async () => {
    await h.call(h.me, "POST", `/api/letters/${id}/resolve`, {});
    const r = await edit("partner", id, { title: "解決後" });
    expect(r.status).toBe(409);
    expect((await h.q("select title from public.letters where id=$1", [id]))[0].title).toBe("2回目");
    await h.call(h.me, "POST", `/api/letters/${id}/unresolve`, {});
    expect((await edit("partner", id, { title: "取り消し後" })).status).toBe(200);
  });
  it("管理者が非表示にしたお便りは、送信者から見えないので編集もできない", async () => {
    await h.call(h.me, "POST", `/api/letters/${id}/hide`, {});
    expect((await edit("partner", id, { title: "隠し後" })).status).toBe(404);
  });
  it("管理者が自分のお便りを編集しても、確認済みは外れない", async () => {
    const a = (await h.call(h.me, "POST", "/api/letters", { type: "other", title: "自分", body: "自分の" })).body.letter.id;
    await h.call(h.me, "POST", `/api/letters/${a}/read`, {});
    const r = await edit("me", a);
    expect(r.status).toBe(200);
    expect(r.body.letter.readAt).toBeTruthy();
  });
});

describe("通知が飛ぶ場面", () => {
  it("お便りが届く→管理者へ。編集→管理者へ。解決→送信者へ。中身は通知に入れない", async () => {
    const l = (await h.call(h.partner, "POST", "/api/letters", { type: "error", title: "秘密の題名", body: "秘密の本文" })).body.letter;
    expect(to(EP("admin1"))).toHaveLength(1);
    expect(to(EP("kare1"))).toHaveLength(0);
    expect(JSON.stringify(sent)).not.toMatch(/秘密/);
    expect(to(EP("admin1"))[0].msg).toMatchObject({ url: `/letters/${l.id}` });
    sent.length = 0;
    await h.call(h.partner, "PATCH", `/api/letters/${l.id}`, { type: "error", title: "直す", body: "直す" });
    expect(to(EP("admin1"))).toHaveLength(1);
    sent.length = 0;
    await h.call(h.me, "POST", `/api/letters/${l.id}/resolve`, {});
    expect(to(EP("kare1"))).toHaveLength(1);
    expect(to(EP("admin1"))).toHaveLength(0);
    sent.length = 0;
    await h.call(h.me, "POST", `/api/letters/${l.id}/resolve`, {}); // 二重に解決しても、通知は増えない
    expect(sent).toHaveLength(0);
    // 管理者が自分で送ったお便りは、誰にも通知しない
    await h.call(h.me, "POST", "/api/letters", { type: "other", title: "a", body: "b" });
    expect(sent).toHaveLength(0);
  });
  it("お金の記録・返済・相殺は、した人ではなく相手へ。金額は入れない", async () => {
    const d = await h.call(h.me, "POST", "/api/debts", { title: "ランチ", memo: "", entry: manualEntry({ totalPaid: 7777, amount: 3333 }) });
    expect(d.status).toBe(201);
    expect(to(EP("kare1"))).toHaveLength(1);
    expect(to(EP("admin1"))).toHaveLength(0);
    expect(JSON.stringify(sent)).not.toMatch(/7777|3333/);
    sent.length = 0;
    const p = await h.call(h.partner, "POST", `/api/debts/${d.body.id}/payments`, { full: false, amount: 100, paidOn: "2026-12-02", memo: "" });
    expect(p.status).toBe(201);
    expect(to(EP("admin1"))).toHaveLength(1);
    expect(to(EP("kare1"))).toHaveLength(0);
    sent.length = 0;
    // 失敗した操作・送信前に弾かれた操作は、通知しない
    await h.call(h.partner, "POST", `/api/debts/${d.body.id}/payments`, { full: false, amount: 999999, paidOn: "2026-12-02", memo: "" });
    await h.call(h.me, "POST", "/api/debts", { title: "", memo: "", entry: manualEntry() });
    expect(sent).toHaveLength(0);
  });
  it("同じ操作の再送（二重送信防止で、結果だけ返る場合）でも通知が暴発しない", async () => {
    const key = "dup-key-123456789";
    const body = { title: "重複", memo: "", entry: manualEntry() };
    await h.call(h.me, "POST", "/api/debts", body, { key });
    sent.length = 0;
    const again = await h.call(h.me, "POST", "/api/debts", body, { key });
    expect(again.status).toBe(201); // 保存済みの結果が返る
    expect(sent).toHaveLength(0); // 保存済みの結果を返すだけなので、通知は重ねて出さない
  });
  it("受け取りをオフにした種類は届かない。他の種類は届く", async () => {
    await h.call(h.partner, "PATCH", "/api/push/prefs", { money: false });
    await h.call(h.me, "POST", "/api/debts", { title: "オフ確認", memo: "", entry: manualEntry() });
    expect(sent).toHaveLength(0);
    await h.call(h.me, "POST", "/api/letters/resolutions/seen", {});
    await h.call(h.partner, "PATCH", "/api/push/prefs", { money: true, letters: false });
    const l = (await h.call(h.me, "POST", "/api/letters", { type: "other", title: "a", body: "b" })).body.letter; // 管理者→(通知なし)
    void l;
    await h.call(h.partner, "POST", "/api/letters", { type: "other", title: "a", body: "b" });
    expect(to(EP("admin1"))).toHaveLength(1);
    await h.call(h.partner, "PATCH", "/api/push/prefs", { letters: true });
  });
  it("無効になった端末（404/410）は、登録から自動で消える。他の端末への送信は続く", async () => {
    await sub("partner", EP("gone-device"));
    sent.length = 0;
    await h.call(h.me, "POST", "/api/debts", { title: "掃除", memo: "", entry: manualEntry() });
    expect(to(EP("gone-device"))).toHaveLength(1);
    expect(to(EP("kare1"))).toHaveLength(1);
    expect(await h.q("select 1 from public.push_subscriptions where endpoint=$1", [EP("gone-device")])).toHaveLength(0);
  });
  it("通知の送信が失敗（例外）しても、元の操作は成功する", async () => {
    setPushSender(async () => { throw new Error("network down"); });
    const r = await h.call(h.me, "POST", "/api/debts", { title: "通信失敗でも", memo: "", entry: manualEntry() });
    expect(r.status).toBe(201);
    const l = await h.call(h.partner, "POST", "/api/letters", { type: "other", title: "a", body: "b" });
    expect(l.status).toBe(201);
    setPushSender(async (s, m) => { sent.push({ sub: s, msg: m }); return "ok"; });
  });
  it("生理の記録は通知しない", async () => {
    sent.length = 0;
    const r = await h.call(h.me, "POST", "/api/periods", { startOn: "2026-12-01", endOn: "2026-12-05" });
    expect([200, 201, 400]).toContain(r.status);
    await h.call(h.me, "POST", "/api/spotting", { occurredOn: "2026-12-10" });
    expect(sent).toHaveLength(0);
  });
});

describe("相手がログインした通知", () => {
  const login = (nick: string, pw: string) =>
    auth.loginHandler(new Request("http://app.test/api/auth/login", {
      method: "POST",
      headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json", "x-real-ip": "10.0.0.7" },
      body: JSON.stringify({ nickname: nick, password: pw }),
    }));
  it("ログインすると相手に通知。6時間は重ねて通知しない。失敗したログインでは通知しない", async () => {
    sent.length = 0;
    expect((await login("かれ", "wrong-password-xx")).status).toBe(401);
    expect(sent).toHaveLength(0);
    expect((await login("かれ", PW_MEMBER)).status).toBe(200);
    expect(to(EP("admin1"))).toHaveLength(1);
    expect(to(EP("kare1"))).toHaveLength(0);
    expect(to(EP("admin1"))[0].msg.body).toContain("かれ");
    expect((await login("かれ", PW_MEMBER)).status).toBe(200);
    expect(to(EP("admin1"))).toHaveLength(1); // 増えない
    await h.q("update public.user_settings set login_notified_at = now() - interval '7 hours' where user_id=$1", [h.partner.id]);
    await login("かれ", PW_MEMBER);
    expect(to(EP("admin1"))).toHaveLength(2);
  });
  it("相手がオフにしていたら通知しない", async () => {
    await h.call(h.me, "PATCH", "/api/push/prefs", { login: false });
    await h.q("update public.user_settings set login_notified_at = null where user_id=$1", [h.partner.id]);
    sent.length = 0;
    await login("かれ", PW_MEMBER);
    expect(sent).toHaveLength(0);
  });
});
