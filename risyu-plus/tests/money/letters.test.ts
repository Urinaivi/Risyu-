/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as auth from "@/server/api/auth";
import { bootstrap, PW_ADMIN, PW_MEMBER, type Harness } from "./harness";

let h: Harness;
beforeAll(async () => { h = await bootstrap(); });
afterAll(async () => { await h.close(); });

const send = (u: "me" | "partner", o: Record<string, unknown> = {}) =>
  h.call(h[u], "POST", "/api/letters", { type: "error", title: "ボタンが押せない", body: "お金の画面でエラーが出ます", ...o });
const act = (u: "me" | "partner", id: string, a: string) => h.call(h[u], "POST", `/api/letters/${id}/${a}`, {});

describe("お便りの送信と閲覧権限", () => {
  let fromPartner = "", fromAdmin = "";
  it("2人とも送れる。入力は検証される", async () => {
    const a = await send("partner");
    expect(a.status).toBe(201);
    fromPartner = a.body.letter.id;
    expect(a.body.letter).toMatchObject({ senderName: "かれ", readAt: null, resolvedAt: null, hidden: false, mine: true });
    const b = await send("me", { type: "request", title: "管理者のメモ" });
    expect(b.status).toBe(201);
    fromAdmin = b.body.letter.id;
    for (const o of [{ type: "x" }, { title: "  " }, { title: "あ".repeat(51) }, { body: "あ".repeat(1001) }, { title: "a\u0000b" }])
      expect((await send("partner", o)).status, JSON.stringify(o)).toBe(400);
    expect((await h.call(h.partner, "POST", "/api/letters", { type: "other", title: "x", body: "y" }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.partner, "GET", "/api/letters", undefined, { noCookie: true })).status).toBe(401);
  });
  it("管理者は全件、彼氏は自分が送った分だけ。他人の分は404", async () => {
    expect((await h.call(h.me, "GET", "/api/letters")).body.letters).toHaveLength(2);
    const mine = (await h.call(h.partner, "GET", "/api/letters")).body.letters;
    expect(mine.map((l: any) => l.id)).toEqual([fromPartner]);
    expect((await h.call(h.partner, "GET", `/api/letters/${fromAdmin}`)).status).toBe(404);
    expect((await h.call(h.partner, "GET", `/api/letters/${fromPartner}`)).body.letter.body).toContain("エラー");
    expect((await h.call(h.partner, "GET", "/api/letters/not-a-uuid")).status).toBe(404);
    // 権限のない操作：見えないものは404、見えるものは403
    expect((await act("partner", fromAdmin, "resolve")).status).toBe(404);
    expect((await act("partner", fromPartner, "resolve")).status).toBe(403);
    expect((await act("partner", fromPartner, "hide")).status).toBe(403);
    expect((await act("partner", fromPartner, "read")).status).toBe(403);
    expect((await h.call(h.partner, "GET", "/api/letters?view=hidden")).status).toBe(403);
  });
  it("管理者が送った分も、開くまで未読", async () => {
    expect((await h.call(h.me, "GET", "/api/letters/counts")).body.unread).toBe(2);
    expect((await h.call(h.me, "GET", `/api/letters/${fromAdmin}`)).body.letter.readAt).toBeNull(); // 取得だけでは既読にならない
    expect((await act("me", fromAdmin, "read")).body.letter.readAt).not.toBeNull();
    expect((await h.call(h.me, "GET", "/api/letters/counts")).body.unread).toBe(1);
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unread).toBe(0); // 彼氏には未読数を出さない
  });
});

describe("解決・通知・非表示", () => {
  let id = "";
  it("解決すると彼氏に通知が出て、確認すると消える", async () => {
    id = (await send("partner", { title: "解決テスト" })).body.letter.id;
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(0);
    const r = await act("me", id, "resolve");
    expect(r.body.letter).toMatchObject({ resolvedByName: "りな" });
    expect(r.body.letter.readAt).not.toBeNull();
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(1);
    expect((await h.call(h.partner, "GET", `/api/letters/${id}`)).body.letter.resolvedAt).not.toBeNull();
    expect((await h.call(h.me, "POST", "/api/letters/resolutions/seen", {})).body.marked).toBe(0); // 管理者側は対象なし
    expect((await h.call(h.partner, "POST", "/api/letters/resolutions/seen", {})).body.marked).toBe(1);
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(0);
  });
  it("解決を取り消すと、通知も消える", async () => {
    const id2 = (await send("partner", { title: "取り消しテスト" })).body.letter.id;
    await act("me", id2, "resolve");
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(1);
    const u = await act("me", id2, "unresolve");
    expect(u.body.letter).toMatchObject({ resolvedAt: null, resolvedByName: null });
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(0);
    expect((await h.q("select resolution_seen_at from public.letters where id=$1", [id2]))[0].resolution_seen_at).toBeNull();
  });
  it("管理者自身のお便りを解決しても、通知は出ない", async () => {
    const mine = (await send("me", { title: "自分用" })).body.letter.id;
    await act("me", mine, "resolve");
    expect((await h.call(h.me, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(0);
  });
  it("一覧の表示切替（未解決／解決済み／非表示）", async () => {
    const titles = async (v: string) => (await h.call(h.me, "GET", `/api/letters?view=${v}`)).body.letters.map((l: any) => l.title);
    expect(await titles("resolved")).toContain("解決テスト");
    expect(await titles("open")).not.toContain("解決テスト");
    expect((await h.call(h.me, "GET", "/api/letters?view=zzz")).status).toBe(400);
  });
  it("非表示にすると彼氏の一覧からも消える。データは残り、管理者は非表示一覧で見られる", async () => {
    expect((await h.call(h.partner, "GET", "/api/letters")).body.letters.map((l: any) => l.id)).toContain(id);
    expect((await act("me", id, "hide")).body.letter.hidden).toBe(true);
    expect((await h.call(h.partner, "GET", "/api/letters")).body.letters.map((l: any) => l.id)).not.toContain(id);
    expect((await h.call(h.partner, "GET", `/api/letters/${id}`)).status).toBe(404);
    expect((await h.call(h.me, "GET", "/api/letters?view=hidden")).body.letters.map((l: any) => l.id)).toEqual([id]);
    expect((await h.q("select count(*)::int c from public.letters where id=$1", [id]))[0].c).toBe(1);
    // 非表示になった解決は、通知にも数えない
    expect((await h.call(h.partner, "GET", "/api/letters/counts")).body.unseenResolutions).toBe(0);
  });
});

describe("DBの保護", () => {
  it("送信者・日時は変更できず、削除もできない。解決後は内容も変更できない（DBが拒否）", async () => {
    const id = (await send("partner", { title: "不変" })).body.letter.id;
    await expect(h.q("update public.letters set sender_id=$2 where id=$1", [id, h.me.id])).rejects.toThrow();
    await expect(h.q("update public.letters set created_at=now()-interval '1 day' where id=$1", [id])).rejects.toThrow();
    await expect(h.q("update public.letter_edits set old_body='x'")).resolves.toBeDefined(); // 履歴がまだ無いので0件
    await h.q("update public.letters set body='直し' where id=$1", [id]); // 未解決の本文変更は、履歴つきで許可
    expect((await h.q("select old_body from public.letter_edits where letter_id=$1", [id]))[0].old_body).toContain("エラー");
    await expect(h.q("update public.letter_edits set old_body='改ざん' where letter_id=$1", [id])).rejects.toThrow();
    await expect(h.q("delete from public.letter_edits where letter_id=$1", [id])).rejects.toThrow();
    await expect(h.q("delete from public.letters where id=$1", [id])).rejects.toThrow();
    await expect(h.q("update public.letters set resolved_at=now() where id=$1", [id])).rejects.toThrow(); // 解決者なし
    await expect(h.q("update public.letters set resolution_seen_at=now() where id=$1", [id])).rejects.toThrow(); // 未解決で確認済み
    await expect(h.q("insert into public.letters (sender_id,type,title,body) values ($1,'bad','a','b')", [h.me.id])).rejects.toThrow();
    await h.q("update public.letters set resolved_at=now(), resolved_by=$2 where id=$1", [id, h.me.id]);
    await expect(h.q("update public.letters set body='解決後の改ざん' where id=$1", [id])).rejects.toThrow();

  });
  it("新しいテーブルはRLS有効", async () => {
    const r = await h.q(`select relname, relrowsecurity from pg_class where relname in ('letters','user_settings','letter_edits','push_config','push_subscriptions')`);
    expect(r).toHaveLength(5);
    expect(r.every((x) => x.relrowsecurity)).toBe(true);
  });
});

describe("マイページ：プロフィール・パスワード・表示設定", () => {
  const jpeg = (n = 1000) => "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString("base64");
  it("ニックネーム変更：重複は409、空や長すぎは400、本人のものだけ変わる", async () => {
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: "かれぴ" })).body.nickname).toBe("かれぴ");
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: "りな" })).status).toBe(409);
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: "ＲＩＮＡ" })).status).toBe(200);
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { nickname: "rina" })).status).toBe(409); // 全角・大小を同一視
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: " " })).status).toBe(400);
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: "あ".repeat(21) })).status).toBe(400);
    expect((await h.call(h.partner, "PATCH", "/api/me/profile", {})).status).toBe(400);
    expect((await h.call(h.me, "GET", "/api/me/profile")).body.nickname).toBe("りな");
    await h.call(h.partner, "PATCH", "/api/me/profile", { nickname: "かれ" });
  });
  it("プロフィール画像：JPEG・100KB以下のみ。削除できる", async () => {
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: jpeg() })).body.avatar).toMatch(/^data:image\/jpeg/);
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: jpeg(100 * 1024 + 10) })).status).toBe(400);
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: "data:image/png;base64,AAAA" })).status).toBe(400);
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: "data:image/jpeg;base64," + Buffer.from("<script>alert(1)</script>").toString("base64") })).status).toBe(400);
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: "javascript:alert(1)" })).status).toBe(400);
    expect((await h.call(h.partner, "GET", "/api/me/profile")).body.avatar).toBeNull(); // 他人の画像は変わらない
    expect((await h.call(h.me, "PATCH", "/api/me/profile", { avatar: null })).body.avatar).toBeNull();
    await expect(h.q("update public.users set avatar=$2 where id=$1", [h.me.id, "data:image/png;base64,AAAA"])).rejects.toThrow();
  });
  it("表示設定：light/dark のみ。本人の分だけ変わる", async () => {
    expect((await h.call(h.me, "GET", "/api/me/profile")).body.theme).toBe("light");
    expect((await h.call(h.me, "PATCH", "/api/me/settings", { theme: "dark" })).body.theme).toBe("dark");
    expect((await h.call(h.me, "PATCH", "/api/me/settings", { theme: "dark" })).status).toBe(200); // 何度でも
    expect((await h.call(h.partner, "GET", "/api/me/profile")).body.theme).toBe("light");
    expect((await h.call(h.me, "PATCH", "/api/me/settings", { theme: "neon" })).status).toBe(400);
    expect((await h.q("select count(*)::int c from public.user_settings"))[0].c).toBe(1);
    // テーマカラー：色だけ変えても、明るさは保たれる。大文字は小文字にそろえる。不正な値・空の送信は拒否
    const color = await h.call(h.me, "PATCH", "/api/me/settings", { themeColor: "#5AA9EE" });
    expect(color.body).toEqual({ theme: "dark", themeColor: "#5aa9ee" });
    expect((await h.call(h.me, "PATCH", "/api/me/settings", { theme: "light" })).body).toEqual({ theme: "light", themeColor: "#5aa9ee" });
    for (const bad of ["red", "#fff", "#12345g", "url(x)", 5, ""]) expect((await h.call(h.me, "PATCH", "/api/me/settings", { themeColor: bad })).status, String(bad)).toBe(400);
    expect((await h.call(h.me, "PATCH", "/api/me/settings", {})).status).toBe(400);
    expect((await h.call(h.me, "GET", "/api/me/profile")).body.themeColor).toBe("#5aa9ee");
    expect((await h.call(h.partner, "GET", "/api/me/profile")).body.themeColor).toBeNull(); // 相手の画面には影響しない
    expect((await h.call(h.me, "PATCH", "/api/me/settings", { themeColor: null })).body.themeColor).toBeNull();
    await expect(h.q("update public.user_settings set theme_color = 'red'")).rejects.toThrow(); // DBの制約
    });
  it("パスワード変更：今のパスワードが必要、方針チェック、ほかの端末は無効、新しいパスワードでログインできる", async () => {
    const login = async (nick: string, pw: string) => auth.loginHandler(new Request("http://app.test/api/auth/login", {
      method: "POST", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json", "x-real-ip": "10.0.0.77" },
      body: JSON.stringify({ nickname: nick, password: pw }),
    }));
    const other = await login("かれ", PW_MEMBER);
    const otherCookie = (other.headers.get("set-cookie") ?? "").split(";")[0];
    const before = (await h.q("select count(*)::int c from public.sessions where user_id=$1", [h.partner.id]))[0].c;
    expect(before).toBe(2);
    expect((await h.call(h.partner, "PATCH", "/api/me/password", { currentPassword: "wrong-password-xx", newPassword: "N3w#Passw0rd-zz" })).status).toBe(403);
    expect((await h.call(h.partner, "PATCH", "/api/me/password", { currentPassword: PW_MEMBER, newPassword: "short" })).status).toBe(400);
    expect((await h.call(h.partner, "PATCH", "/api/me/password", { currentPassword: PW_MEMBER, newPassword: PW_MEMBER })).status).toBe(400);
    expect((await h.call(h.partner, "PATCH", "/api/me/password", { currentPassword: PW_MEMBER, newPassword: "N3w#Passw0rd-zz" }, { csrf: null })).status).toBe(403);
    expect((await h.call(h.partner, "PATCH", "/api/me/password", { currentPassword: PW_MEMBER, newPassword: "N3w#Passw0rd-zz" })).status).toBe(200);
    // 変更した端末は使い続けられ、ほかの端末は無効になる
    expect((await h.call(h.partner, "GET", "/api/me/profile")).status).toBe(200);
    expect((await h.call({ ...h.partner, cookie: otherCookie }, "GET", "/api/me/profile")).status).toBe(401);
    expect((await login("かれ", PW_MEMBER)).status).toBe(401);
    expect((await login("かれ", "N3w#Passw0rd-zz")).status).toBe(200);
    // 管理者の変更は、管理者自身のパスワードを使う（相手のものは変えられない）
    expect((await h.call(h.me, "PATCH", "/api/me/password", { currentPassword: "N3w#Passw0rd-zz", newPassword: "Another#Pass-12345" })).status).toBe(403);
    expect((await login("りな", PW_ADMIN)).status).toBe(200);
  });
});

describe("本文は任意", () => {
  it("空でも送れる", async () => {
    expect((await send("partner", { body: "" })).status).toBe(201);
  });
});
