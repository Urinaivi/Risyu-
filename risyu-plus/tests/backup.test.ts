/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../scripts/migrate.mjs";
import { sslOptionsFor, stripSslParams, pgConfig } from "../scripts/db-ssl.mjs";
import { decryptBackup, encryptBackup, checkPassphrase, BackupError } from "@/server/backup/crypto";
import { collectData, restoreData, TABLES, EXCLUDED_TABLES, LOCKED_PASSWORD_HASH, type BackupData } from "@/server/backup/data";
import { verifySecret } from "@/server/auth/password";
import { bootstrap, manualEntry, PW_ADMIN, PW_MEMBER, type Harness } from "./money/harness";
import { createTestDatabase } from "./db/helpers";

const PASS = "ひみつの合言葉-2026-bk";

describe("暗号化", () => {
  const sample = { hello: "こんにちは", n: [1, 2, 3] };
  it("暗号化して戻せる。ファイルに中身がそのまま出ない", async () => {
    const f = await encryptBackup(sample, PASS);
    expect(f.toString("utf8")).not.toContain("こんにちは");
    expect(JSON.parse(f.toString("utf8"))).toMatchObject({ format: "risyu-backup", cipher: "aes-256-gcm", kdf: { name: "scrypt", N: 65536 } });
    expect(await decryptBackup(f, PASS)).toEqual(sample);
  });
  it("同じ内容でも、毎回違うファイルになる（ソルトとIVが毎回変わる）", async () => {
    const a = await encryptBackup(sample, PASS);
    const b = await encryptBackup(sample, PASS);
    expect(a.equals(b)).toBe(false);
  });
  it("パスフレーズ違い・改ざん・壊れたファイルは、同じエラーで拒否される", async () => {
    const f = await encryptBackup(sample, PASS);
    await expect(decryptBackup(f, PASS + "x")).rejects.toThrow("パスフレーズが違うか");
    const e = JSON.parse(f.toString("utf8"));
    const flip = (b64: string) => { const b = Buffer.from(b64, "base64"); b[0] ^= 1; return b.toString("base64"); };
    for (const k of ["data", "tag", "iv"]) {
      await expect(decryptBackup(Buffer.from(JSON.stringify({ ...e, [k]: flip(e[k]) })), PASS), k).rejects.toThrow("パスフレーズが違うか");
    }
    await expect(decryptBackup(Buffer.from(JSON.stringify({ ...e, kdf: { ...e.kdf, salt: flip(e.kdf.salt) } })), PASS)).rejects.toThrow(BackupError);
    await expect(decryptBackup(Buffer.from("not json"), PASS)).rejects.toThrow("形式が正しくありません");
    await expect(decryptBackup(Buffer.from(JSON.stringify({ ...e, version: 2 })), PASS)).rejects.toThrow("形式が正しくありません");
  });
  it("細工された鍵設定（巨大なN）は、計算を始める前に拒否する", async () => {
    const e = JSON.parse((await encryptBackup(sample, PASS)).toString("utf8"));
    const t0 = Date.now();
    await expect(decryptBackup(Buffer.from(JSON.stringify({ ...e, kdf: { ...e.kdf, N: 2 ** 22 } })), PASS)).rejects.toThrow("形式が正しくありません");
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it("全角・半角の違いは同じパスフレーズとして扱う。短すぎるものは拒否", async () => {
    const f = await encryptBackup(sample, "ＡＢＣＤＥＦＧＨＩＪＫＬ１２３");
    expect(await decryptBackup(f, "ABCDEFGHIJKL123")).toEqual(sample);
    expect(checkPassphrase("short")).toMatch(/12文字以上/);
    expect(checkPassphrase("a".repeat(12))).toMatch(/繰り返し/);
    expect(checkPassphrase(PASS)).toBeNull();
    await expect(encryptBackup(sample, "short")).rejects.toThrow(BackupError);
  });
});

describe("DB接続のSSL設定", () => {
  const CERT = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
  it("手元のDBはSSLなし", () => {
    expect(sslOptionsFor("postgres://postgres@127.0.0.1:5432/x", {})).toBeUndefined();
    expect(sslOptionsFor("postgres://u:p@localhost/x", {})).toBeUndefined();
  });
  it("手元以外は、証明書が必須。なければ接続しない", () => {
    expect(() => sslOptionsFor("postgres://u:p@aws-0.pooler.supabase.com:6543/postgres", {})).toThrow("証明書が設定されていません");
  });
  it("証明書があれば、確認ありで接続する（改行が \\n と書かれていても可）", () => {
    const o = sslOptionsFor("postgres://u:p@h.supabase.com/x", { DATABASE_CA_CERT: CERT });
    expect(o).toMatchObject({ rejectUnauthorized: true, ca: CERT });
    expect(sslOptionsFor("postgres://u:p@h.supabase.com/x", { DATABASE_CA_CERT: CERT.replaceAll("\n", "\\n") })?.ca).toBe(CERT);
    expect(() => sslOptionsFor("postgres://u:p@h.supabase.com/x", { DATABASE_CA_CERT: "abc" })).toThrow("DATABASE_CA_CERT");
    expect(sslOptionsFor("postgres://u:p@h/x", { DATABASE_CA_CERT: CERT, DATABASE_SSL_SKIP_HOSTNAME_CHECK: "1" })?.checkServerIdentity).toBeTypeOf("function");
  });
  it("確認なしは、明示したときだけ", () => {
    expect(sslOptionsFor("postgres://u:p@h/x", { DATABASE_SSL_NO_VERIFY: "1" })).toEqual({ rejectUnauthorized: false });
    expect(() => sslOptionsFor("postgres://u:p@h/x", { DATABASE_SSL_NO_VERIFY: "0" })).toThrow();
  });
  it("URLの sslmode は取り除く（こちらの設定を優先する）", () => {
    expect(stripSslParams("postgres://u:p@h/x?sslmode=require")).toBe("postgres://u:p@h/x");
    expect(stripSslParams("postgres://u:p@h/x?a=1&sslmode=require&b=2")).toBe("postgres://u:p@h/x?a=1&b=2");
    expect(pgConfig("postgres://postgres@127.0.0.1:5432/x?sslmode=disable", {})).toEqual({ connectionString: "postgres://postgres@127.0.0.1:5432/x", ssl: undefined });
  });
});

describe("バックアップの書き出し（API）と復元", () => {
  let h: Harness;
  let blank: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    h = await bootstrap();
    blank = await createTestDatabase();
    // ひととおりのデータを作る
    const debt = async (u: "me" | "partner", total: number, amount: number, side: string, title: string) =>
      (await h.call(h[u], "POST", "/api/debts", { title, memo: "メモ", entry: manualEntry({ debtorSide: side, totalPaid: total, amount, occurredOn: "2026-11-05" }) })).body.id as string;
    const big = await debt("me", 3500, 3500, "partner", "3500円");
    const a = await debt("partner", 1200, 1200, "partner", "1200円");
    await h.call(h.partner, "POST", `/api/debts/${big}/payments`, { amount: 300, paidOn: "2026-11-06", memo: "" });
    const pay2 = await h.call(h.partner, "POST", `/api/debts/${big}/payments`, { amount: 100, paidOn: "2026-11-07", memo: "取消予定" });
    const pid = pay2.body.payment?.id ?? (await h.q(`select id from public.payments where amount = 100`))[0].id;
    await h.call(h.me, "POST", `/api/payments/${pid}/void`);
    const pv = (await h.call(h.me, "GET", "/api/offsets/preview")).body;
    const off = await h.call(h.me, "POST", "/api/offsets", { expectedVersion: pv.version });
    const rp = (await h.call(h.me, "GET", `/api/offsets/${off.body.id}/reversals/preview?debtId=${a}`)).body;
    await h.call(h.me, "POST", `/api/offsets/${off.body.id}/reversals`, { expectedVersion: rp.version, debtId: a });
    await h.call(h.me, "POST", "/api/memos", { date: "2026-12-10", body: "映画" });
    await h.call(h.me, "POST", "/api/periods", { start: "2026-10-01", end: "2026-10-05" });
    await h.call(h.me, "POST", "/api/spotting", { date: "2026-10-20" });
    await h.call(h.partner, "POST", "/api/wishes", { name: "トートバッグ", rating: 4 });
    await h.call(h.partner, "POST", "/api/letters", { type: "error", title: "ボタン", body: "押せません" });
    await h.call(h.me, "PUT", "/api/gas-settings", { distance: "12.5", efficiency: "9.9", price: "168.3" }, { key: null });
    const jpeg = "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 1)]).toString("base64");
    await h.call(h.me, "PATCH", "/api/me/profile", { avatar: jpeg });
    await h.call(h.me, "PATCH", "/api/me/settings", { theme: "dark" });
    await h.q(`insert into public.recovery_credentials (user_id, key_hash) values ($1, '$argon2id$dummy') on conflict do nothing`, [h.me.id]);
  }, 60_000);
  afterAll(async () => { await blank.drop(); await h.close(); });

  const exportReq = (u: any, body: any, opts: any = {}) => h.call(u, "POST", "/api/backup/export", body, { key: null, ...opts });

  it("管理者だけが、パスワードの再入力と合言葉つきで書き出せる", async () => {
    expect((await exportReq(h.partner, { password: PW_MEMBER, passphrase: PASS })).status).toBe(403);
    expect((await exportReq(h.me, { password: PW_ADMIN, passphrase: PASS }, { csrf: null })).status).toBe(403);
    expect((await exportReq(h.me, { password: PW_ADMIN, passphrase: PASS }, { noCookie: true })).status).toBe(401);
    expect((await exportReq(h.me, { password: PW_ADMIN, passphrase: PASS }, { origin: "http://evil.test" })).status).toBe(403);
    expect((await exportReq(h.me, { password: "wrong-password-xx", passphrase: PASS })).status).toBe(403);
    expect((await exportReq(h.me, { password: PW_ADMIN, passphrase: "short" })).status).toBe(400);
    expect((await exportReq(h.me, { password: PW_ADMIN })).status).toBe(400);
  });
  it("書き出したファイルは暗号化されていて、秘密の情報は入っていない", async () => {
    const r = await exportReq(h.me, { password: PW_ADMIN, passphrase: PASS });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="risyu-backup-\d{8}-\d{6}\.risyubak"$/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const text = r.raw.toString("utf8");
    for (const s of ["りな", "3500円", "映画", "argon2id"]) expect(text).not.toContain(s);
    const data = (await decryptBackup(r.raw, PASS)) as BackupData;
    expect(data.mode).toBe("export");
    const json = JSON.stringify(data);
    for (const s of ["password_hash", "argon2id", "token_hash", "key_hash", "code_hash"]) expect(json, s).not.toContain(s);
    for (const t of ["sessions", "invites", "recovery_credentials", "login_attempts", "idempotency_keys"]) expect(data.tables[t], t).toBeUndefined();
    expect(data.counts.users).toBe(2);
    expect(data.counts.debts).toBe(2);
    expect(data.counts.payments).toBe(2);
    expect(data.counts.offset_transactions).toBe(1);
    expect(data.counts.letters).toBe(1);
    // 書き出しでセッションなどが壊れない
    expect((await h.call(h.me, "GET", "/api/home")).status).toBe(200);
  });
  it("全テーブルが、バックアップの対象か除外のどちらかに入っている（追加し忘れ防止）", async () => {
    const tables = (await h.q(`select table_name from information_schema.tables where table_schema = 'public'`)).map((r) => r.table_name as string);
    const known = new Set([...TABLES.map((t) => t.name), ...EXCLUDED_TABLES]);
    expect(tables.filter((t) => !known.has(t))).toEqual([]);
    expect([...known].filter((t) => !tables.includes(t))).toEqual([]);
  });

  const snapshot = async (url: string) => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      const d = await collectData(async (t, p) => (await c.query(t, p)).rows, "full", new Date(0));
      const sorted: Record<string, string[]> = {};
      for (const [k, rows] of Object.entries(d.tables)) sorted[k] = rows.map((r) => JSON.stringify(r)).sort();
      return sorted;
    } finally { await c.end(); }
  };
  const restoreInto = async (url: string, data: BackupData) => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      await c.query("begin");
      try { const r = await restoreData(async (t, p) => (await c.query(t, p)).rows, data); await c.query("commit"); return r; }
      catch (e) { await c.query("rollback"); throw e; }
    } finally { await c.end(); }
  };

  it("完全バックアップを空のDBに戻すと、全テーブルが同じになる", async () => {
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    const full = await collectData(async (t, p) => (await c.query(t, p)).rows, "full");
    await c.end();
    expect(full.counts.recovery_credentials).toBe(1);
    expect(full.tables.users[0].password_hash).toMatch(/^\$argon2id\$/);
    // 暗号化→復号を通したものを戻す
    const back = (await decryptBackup(await encryptBackup(full, PASS), PASS)) as BackupData;
    await migrate(blank.url, { log: () => undefined });
    const restored = await restoreInto(blank.url, back);
    expect(restored.debts).toBe(2);
    expect(await snapshot(blank.url)).toEqual(await snapshot(h.db.url));
  }, 60_000);
  it("すでにデータがあるDBや、版の違うDBには戻せない", async () => {
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    const full = await collectData(async (t, p) => (await c.query(t, p)).rows, "full");
    await c.end();
    await expect(restoreInto(blank.url, full)).rejects.toThrow("すでにデータがあります");
    const other = await createTestDatabase();
    try {
      await migrate(other.url, { log: () => undefined });
      await expect(restoreInto(other.url, { ...full, schemaVersion: "20200101000000" })).rejects.toThrow("版");
    } finally { await other.drop(); }
  }, 60_000);
  it("アプリ内の書き出し（export）から戻すと、パスワードは使えない状態になり、データは残る", async () => {
    const r = await exportReq(h.me, { password: PW_ADMIN, passphrase: PASS });
    const data = (await decryptBackup(r.raw, PASS)) as BackupData;
    const other = await createTestDatabase();
    try {
      await migrate(other.url, { log: () => undefined });
      await restoreInto(other.url, data);
      const c = new pg.Client({ connectionString: other.url });
      await c.connect();
      const users = (await c.query(`select nickname, password_hash from public.users order by role`)).rows;
      expect(users.map((u) => u.nickname)).toEqual(["りな", "かれ"]);
      for (const u of users) {
        expect(u.password_hash).toBe(LOCKED_PASSWORD_HASH);
        expect(await verifySecret(PW_ADMIN, u.password_hash)).toBe(false);
        expect(await verifySecret(PW_MEMBER, u.password_hash)).toBe(false);
      }
      expect((await c.query(`select count(*)::int n from public.debts`)).rows[0].n).toBe(2);
      expect((await c.query(`select count(*)::int n from public.sessions`)).rows[0].n).toBe(0);
      expect((await c.query(`select count(*)::int n from public.recovery_credentials`)).rows[0].n).toBe(0);
      await c.end();
    } finally { await other.drop(); }
  }, 60_000);
  it("壊れたデータは、DBの制約で拒否され、途中まで入ることもない", async () => {
    const c = new pg.Client({ connectionString: h.db.url });
    await c.connect();
    const full = await collectData(async (t, p) => (await c.query(t, p)).rows, "full");
    await c.end();
    const bad = structuredClone(full);
    bad.tables.payments[0].amount = 99999; // 残額を超える返済
    const other = await createTestDatabase();
    try {
      await migrate(other.url, { log: () => undefined });
      await expect(restoreInto(other.url, bad)).rejects.toThrow();
      const c2 = new pg.Client({ connectionString: other.url });
      await c2.connect();
      expect((await c2.query(`select count(*)::int n from public.users`)).rows[0].n).toBe(0);
      await c2.end();
    } finally { await other.drop(); }
  }, 60_000);
  it("復旧キーが無い状態でも、管理者が新しく作れる", async () => {
    await h.q(`delete from public.recovery_credentials`);
    const r = await h.call(h.me, "POST", "/api/recovery-key/rotate", { password: PW_ADMIN });
    expect(r.status).toBe(200);
    expect((await h.q(`select count(*)::int n from public.recovery_credentials`))[0].n).toBe(1);
  });
  it("パスワードを何度も間違えると、書き出しも制限される", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await exportReq(h.me, { password: "wrong-password-" + i, passphrase: PASS })).status;
    expect([403, 429]).toContain(last);
  });

});

describe("Node.js なしで使う、まとめSQL", () => {
  it("マイグレーションと同じ内容で、最新の状態になっている（古ければ node scripts/build-setup-sql.mjs で作り直す）", async () => {
    const { readFile } = await import("node:fs/promises");
    const { buildSetupSql, OUTPUT } = await import("../scripts/build-setup-sql.mjs");
    expect(await readFile(OUTPUT, "utf8")).toBe(await buildSetupSql());
  });
  it("空のDBに実行でき、そのあと npm run db:migrate が何も適用しない", async () => {
    const { readFile } = await import("node:fs/promises");
    const { OUTPUT } = await import("../scripts/build-setup-sql.mjs");
    const db = await createTestDatabase();
    try {
      const c = new pg.Client({ connectionString: db.url });
      await c.connect();
      await c.query(await readFile(OUTPUT, "utf8"));
      await c.end();
      expect((await migrate(db.url, { log: () => undefined })).applied).toEqual([]);
    } finally { await db.drop(); }
  }, 60_000);
});
