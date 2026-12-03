/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase } from "../db/helpers";
import { closePool } from "@/server/db";
import { migrate } from "../../scripts/migrate.mjs";
import * as h from "@/server/api/auth";

const ORIGIN = "http://app.test";
const SETUP_KEY = "setup-key-for-tests-1234";
let db: Awaited<ReturnType<typeof createTestDatabase>>;

type Opts = { body?: unknown; cookie?: string; csrf?: string; ip?: string; origin?: string | null; type?: string | null };
function req(method: string, path: string, o: Opts = {}): Request {
  const headers = new Headers({ host: "app.test", "x-real-ip": o.ip ?? "10.0.0.1" });
  if (o.origin !== null) headers.set("origin", o.origin ?? ORIGIN);
  if (o.type !== null && o.body !== undefined) headers.set("content-type", o.type ?? "application/json");
  if (o.cookie) headers.set("cookie", o.cookie);
  if (o.csrf) headers.set("x-csrf-token", o.csrf);
  return new Request(ORIGIN + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
}
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];
const q = async (sql: string, p?: unknown[]) => (await db.query(sql, p)).rows as Record<string, any>[];
const j = async (r: Response) => (await r.json()) as Record<string, any>;

async function setup(nick = "りな", pw = "x7#Qm2!vLp-admin") {
  const r = await h.setupHandler(req("POST", "/api/setup", { body: { setupKey: SETUP_KEY, nickname: nick, password: pw } }));
  return { r, body: await j(r), cookie: cookieOf(r) };
}

beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.url, { log: () => undefined });
  Object.assign(process.env, {
    DATABASE_URL: db.url, SETUP_KEY, APP_SECRET: "test-secret-".padEnd(40, "x"), NODE_ENV: "test",
  });
  delete process.env.APP_ORIGIN;
});
afterAll(async () => { await closePool(); await db.drop(); });

describe("認証フロー（順番に実行）", () => {
  let admin: { cookie: string; csrf: string; recoveryKey: string };
  let memberCookie = "";

  it("未セットアップ：状態が見え、未ログインのAPIは拒否される", async () => {
    expect(await j(await h.statusHandler(req("GET", "/api/public/status")))).toEqual({ setupDone: false, memberExists: false });
    expect((await h.meHandler(req("GET", "/api/auth/me"))).status).toBe(401);
    expect((await h.inviteInfoHandler(req("GET", "/api/invites"))).status).toBe(401);
  });

  it("他サイトからの書き込みは拒否（Origin 不一致・なし・Content-Type 違い）", async () => {
    const body = { setupKey: SETUP_KEY, nickname: "a", password: "x7#Qm2!vLp-admin" };
    expect((await h.setupHandler(req("POST", "/api/setup", { body, origin: "http://evil.test" }))).status).toBe(403);
    expect((await h.setupHandler(req("POST", "/api/setup", { body, origin: null }))).status).toBe(403);
    expect((await h.setupHandler(req("POST", "/api/setup", { body, type: "text/plain" }))).status).toBe(400);
  });

  it("セットアップキーが違うと失敗し、何も作られない", async () => {
    const r = await h.setupHandler(req("POST", "/api/setup", { body: { setupKey: "wrong-key-wrong-key", nickname: "りな", password: "x7#Qm2!vLp-admin" }, ip: "10.9.9.9" }));
    expect(r.status).toBe(403);
    expect((await q("select count(*)::int c from public.users"))[0].c).toBe(0);
  });

  it("同時に2回セットアップしても1回だけ成功し、管理者は1人", async () => {
    const mk = (n: string) => h.setupHandler(req("POST", "/api/setup", { body: { setupKey: SETUP_KEY, nickname: n, password: "x7#Qm2!vLp-admin" } }));
    const rs = await Promise.all([mk("りな"), mk("べつ")]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await q("select count(*)::int c from public.users"))[0].c).toBe(1);
    const ok = rs.find((r) => r.status === 201)!;
    const body = await j(ok);
    admin = { cookie: cookieOf(ok), csrf: body.csrfToken, recoveryKey: body.recoveryKey };
    expect(ok.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect(ok.headers.get("set-cookie")).toMatch(/SameSite=Lax/);
    expect(admin.recoveryKey).toMatch(/^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  });

  it("セットアップは2回目以降は実行できない", async () => {
    expect((await setup("another")).r.status).toBe(409);
  });

  it("パスワード・復旧キーは平文で保存されない", async () => {
    const u = (await q("select password_hash from public.users"))[0];
    const k = (await q("select key_hash from public.recovery_credentials"))[0];
    expect(u.password_hash).toMatch(/^\$argon2id\$/);
    expect(k.key_hash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(await q("select * from public.sessions"))).not.toContain(admin.cookie.split("=")[1]);
  });

  it("ログイン：正しければ成功、誤りは失敗（理由は区別しない）", async () => {
    const ok = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: "x7#Qm2!vLp-admin" }, ip: "10.1.1.1" }));
    expect(ok.status).toBe(200);
    const bad = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: "nope-nope-nope" }, ip: "10.1.1.1" }));
    const none = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "いない人", password: "nope-nope-nope" }, ip: "10.1.1.1" }));
    expect(bad.status).toBe(401);
    expect(none.status).toBe(401);
    expect((await j(bad)).error.message).toBe((await j(none)).error.message);
  });

  it("me：ログイン中は本人が返り、Cookie が壊れていれば拒否", async () => {
    const r = await h.meHandler(req("GET", "/api/auth/me", { cookie: admin.cookie }));
    expect(r.status).toBe(200);
    expect((await j(r)).user.role).toBe("admin");
    expect((await h.meHandler(req("GET", "/api/auth/me", { cookie: "risyu_session=" + "a".repeat(43) }))).status).toBe(401);
  });

  it("招待：CSRFトークンなしは拒否、パスワード誤りは拒否、正しければ発行", async () => {
    const body = { password: "x7#Qm2!vLp-admin" };
    expect((await h.inviteCreateHandler(req("POST", "/api/invites", { body, cookie: admin.cookie }))).status).toBe(403);
    expect((await h.inviteCreateHandler(req("POST", "/api/invites", { body: { password: "bad-password-1" }, cookie: admin.cookie, csrf: admin.csrf }))).status).toBe(403);
    const r = await h.inviteCreateHandler(req("POST", "/api/invites", { body, cookie: admin.cookie, csrf: admin.csrf }));
    expect(r.status).toBe(201);
    const inv = await j(r);
    expect(inv.code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    const stored = await q("select code_hash, expires_at, created_at from public.invites");
    expect(JSON.stringify(stored)).not.toContain(inv.code.replace("-", ""));
    const mins = (new Date(stored[0].expires_at).getTime() - new Date(stored[0].created_at).getTime()) / 60000;
    expect(Math.round(mins)).toBe(60);
    (globalThis as any).__invite = inv.code;
  });

  it("招待コードの誤りは参加できない", async () => {
    const r = await h.joinHandler(req("POST", "/api/join", { body: { inviteCode: "AAAAA-AAAAA", nickname: "かれ", password: "k8#Wn3!xMq-boy" }, ip: "10.2.2.2" }));
    expect(r.status).toBe(400);
  });

  it("招待コードで彼氏が参加でき、同じコードは再利用できない", async () => {
    const code = (globalThis as any).__invite as string;
    const r = await h.joinHandler(req("POST", "/api/join", { body: { inviteCode: code.toLowerCase(), nickname: "かれ", password: "k8#Wn3!xMq-boy" }, ip: "10.2.2.3" }));
    expect(r.status).toBe(201);
    memberCookie = cookieOf(r);
    expect((await j(r)).user.role).toBe("member");
    const again = await h.joinHandler(req("POST", "/api/join", { body: { inviteCode: code, nickname: "さん", password: "k8#Wn3!xMq-boy" }, ip: "10.2.2.3" }));
    expect(again.status).toBe(400);
    expect((await q("select count(*)::int c from public.users"))[0].c).toBe(2);
  });

  it("3人目はDBが拒否する（アプリを通さない直接挿入でも）", async () => {
    await expect(q(`insert into public.users (nickname, nickname_key, role, password_hash) values ('x','x','member','$argon2id$x')`)).rejects.toThrow();
    await expect(q(`insert into public.users (nickname, nickname_key, role, password_hash) values ('y','y','admin','$argon2id$x')`)).rejects.toThrow();
  });

  it("2人揃うと招待は発行できない／彼氏は管理者操作ができない", async () => {
    const meCsrf = (await j(await h.meHandler(req("GET", "/api/auth/me", { cookie: memberCookie })))).csrfToken;
    expect((await h.inviteCreateHandler(req("POST", "/api/invites", { body: { password: "k8#Wn3!xMq-boy" }, cookie: memberCookie, csrf: meCsrf }))).status).toBe(403);
    expect((await h.inviteInfoHandler(req("GET", "/api/invites", { cookie: memberCookie }))).status).toBe(403);
    expect((await h.inviteCreateHandler(req("POST", "/api/invites", { body: { password: "x7#Qm2!vLp-admin" }, cookie: admin.cookie, csrf: admin.csrf }))).status).toBe(409);
    expect((await h.recoveryRotateHandler(req("POST", "/api/recovery-key/rotate", { body: { password: "k8#Wn3!xMq-boy" }, cookie: memberCookie, csrf: meCsrf }))).status).toBe(403);
  });

  it("期限切れの招待は使えない・取り消した招待も使えない（別DB状態で確認）", async () => {
    await q("delete from public.invites");
    await q("delete from public.users where role = 'member'"); // 彼氏を一時的に除去
    const mkInvite = async () => j(await h.inviteCreateHandler(req("POST", "/api/invites", { body: { password: "x7#Qm2!vLp-admin" }, cookie: admin.cookie, csrf: admin.csrf })));
    const a = await mkInvite();
    await q("update public.invites set expires_at = now() - interval '1 second', created_at = now() - interval '2 hours' where used_at is null and revoked_at is null");
    const expired = await h.joinHandler(req("POST", "/api/join", { body: { inviteCode: a.code, nickname: "かれ", password: "k8#Wn3!xMq-boy" }, ip: "10.3.3.3" }));
    expect(expired.status).toBe(400);
    const b = await mkInvite();
    expect((await h.inviteRevokeHandler(req("DELETE", "/api/invites", { cookie: admin.cookie, csrf: admin.csrf }))).status).toBe(200);
    const revoked = await h.joinHandler(req("POST", "/api/join", { body: { inviteCode: b.code, nickname: "かれ", password: "k8#Wn3!xMq-boy" }, ip: "10.3.3.4" }));
    expect(revoked.status).toBe(400);
    // 同時に2人が同じ招待で参加しても1人だけ
    const c = await mkInvite();
    const rs = await Promise.all(["かれ1", "かれ2"].map((n, i) => h.joinHandler(req("POST", "/api/join", { body: { inviteCode: c.code, nickname: n, password: "k8#Wn3!xMq-boy" }, ip: `10.4.4.${i}` }))));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await q("select count(*)::int c from public.users"))[0].c).toBe(2);
    const okRes = rs.find((r) => r.status === 201)!;
    memberCookie = cookieOf(okRes);
  });

  it("失敗5回で15分ロックされ、ロック中は正しいパスワードでも入れない。時間が過ぎれば解除", async () => {
    const attempt = (pw: string) => h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: pw }, ip: "10.5.5.5" }));
    for (let i = 0; i < 5; i++) expect((await attempt("wrong-password-" + i)).status).toBe(401);
    const locked = await attempt("x7#Qm2!vLp-admin");
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBeTruthy();
    // 別の接続元・別アカウントは影響を受けない
    const other = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: "x7#Qm2!vLp-admin" }, ip: "10.5.5.6" }));
    expect(other.status).toBe(200);
    await q("update public.login_attempts set locked_until = now() - interval '1 second'");
    expect((await attempt("x7#Qm2!vLp-admin")).status).toBe(200);
  });

  it("復旧：誤ったキーは失敗し制限される／正しいキーで再設定、旧キー無効・全ログイン無効・新キー発行", async () => {
    const rec = (key: string, nick: string, pw: string, ip = "10.6.6.6") =>
      h.recoverHandler(req("POST", "/api/auth/recover", { body: { recoveryKey: key, nickname: nick, newPassword: pw }, ip }));
    expect((await rec("AAAA-AAAA-AAAA-AAAA-AAAA", "かれ1", "n9#Zr4!yQw-new")).status).toBe(403);
    const ok = await rec(admin.recoveryKey, (await q("select nickname from public.users where role='member'"))[0].nickname, "n9#Zr4!yQw-new");
    expect(ok.status).toBe(200);
    const { newRecoveryKey } = await j(ok);
    expect(newRecoveryKey).not.toBe(admin.recoveryKey);
    // 旧キーはもう使えない
    expect((await rec(admin.recoveryKey, "りな", "m1#Ab2!cDe-again", "10.6.6.7")).status).toBe(403);
    // 既存のログインはすべて無効
    expect((await h.meHandler(req("GET", "/api/auth/me", { cookie: admin.cookie }))).status).toBe(401);
    expect((await h.meHandler(req("GET", "/api/auth/me", { cookie: memberCookie }))).status).toBe(401);
    // 新しいパスワードでログインできる
    const nick = (await q("select nickname from public.users where role='member'"))[0].nickname;
    expect((await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: nick, password: "n9#Zr4!yQw-new" }, ip: "10.6.6.8" }))).status).toBe(200);
    admin.recoveryKey = newRecoveryKey;
  });

  it("復旧キーの同時使用は1回だけ成功する", async () => {
    const nick = "りな";
    const go = (pw: string, ip: string) => h.recoverHandler(req("POST", "/api/auth/recover", { body: { recoveryKey: admin.recoveryKey, nickname: nick, newPassword: pw }, ip }));
    const rs = await Promise.all([go("p1#Aa1!bBcCdD", "10.7.7.1"), go("p2#Aa1!bBcCdD", "10.7.7.2")]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 403]);
  });

  it("ログアウトでセッションが消える", async () => {
    const li = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: (await q("select 1")) && "p1#Aa1!bBcCdD" }, ip: "10.8.8.1" }));
    const li2 = li.status === 200 ? li : await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: "p2#Aa1!bBcCdD" }, ip: "10.8.8.2" }));
    expect(li2.status).toBe(200);
    const cookie = cookieOf(li2);
    expect((await h.logoutHandler(req("POST", "/api/auth/logout", { cookie }))).status).toBe(200);
    expect((await h.meHandler(req("GET", "/api/auth/me", { cookie }))).status).toBe(401);
  });

  it("復旧キーの再生成は管理者がパスワードを入れたときだけ", async () => {
    const pw = (await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: "p1#Aa1!bBcCdD" }, ip: "10.9.1.1" }))).status === 200 ? "p1#Aa1!bBcCdD" : "p2#Aa1!bBcCdD";
    const li = await h.loginHandler(req("POST", "/api/auth/login", { body: { nickname: "りな", password: pw }, ip: "10.9.1.2" }));
    const cookie = cookieOf(li);
    const csrf = (await j(li)).csrfToken;
    expect((await h.recoveryRotateHandler(req("POST", "/api/recovery-key/rotate", { body: { password: "wrong-password-1" }, cookie, csrf }))).status).toBe(403);
    const r = await h.recoveryRotateHandler(req("POST", "/api/recovery-key/rotate", { body: { password: pw }, cookie, csrf }));
    expect(r.status).toBe(200);
    expect((await j(r)).recoveryKey).toMatch(/^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  });
});
