import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../scripts/migrate.mjs";
import { hashSecret, verifySecret } from "@/server/auth/password";
import { createTestDatabase, type TestDatabase } from "../db/helpers";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
  await migrate(db.url, { log: () => undefined });
  const h = await hashSecret("old-password-123");
  const u = (await db.query(`insert into public.users (nickname,nickname_key,role,password_hash) values ('りな','りな','admin',$1) returning id`, [h])).rows[0].id;
  await db.query(`insert into public.recovery_credentials (user_id,key_hash) values ($1,$2)`, [u, h]);
  await db.query(`insert into public.sessions (token_hash,user_id,expires_at) values ('t',$1,now()+interval '1 day')`, [u]);
});
afterAll(async () => { await db.drop(); });

const run = (args: string[], input: string, url = db.url) =>
  spawnSync("npx", ["tsx", "scripts/reset-password.ts", ...args], { input, encoding: "utf8", env: { ...process.env, DATABASE_URL: url } });

describe("緊急リセットスクリプト", () => {
  it("本番風の接続先は --production なしでは実行を拒否する", () => {
    const r = run(["--nickname", "りな"], "new-password-456\n", "postgres://u:p@db.example.supabase.co:5432/postgres");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--production");
  });
  it("弱いパスワードは拒否し、何も変えない", async () => {
    const r = run(["--nickname", "りな"], "short\n");
    expect(r.status).toBe(1);
    const row = (await db.query("select password_hash from public.users")).rows[0];
    expect(await verifySecret("old-password-123", row.password_hash)).toBe(true);
  });
  it("パスワード再設定・全ログイン解除・新しい復旧キー発行", async () => {
    const before = (await db.query("select key_hash from public.recovery_credentials")).rows[0].key_hash;
    const r = run(["--nickname", "りな", "--new-recovery-key"], "Brand-new-pass-789\n");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/([0-9A-Z]{4}-){4}[0-9A-Z]{4}/);
    expect(r.stdout + r.stderr).not.toContain("Brand-new-pass-789");
    const row = (await db.query("select password_hash from public.users")).rows[0];
    expect(await verifySecret("Brand-new-pass-789", row.password_hash)).toBe(true);
    expect((await db.query("select count(*)::int c from public.sessions")).rows[0].c).toBe(0);
    expect((await db.query("select key_hash from public.recovery_credentials")).rows[0].key_hash).not.toBe(before);
  });
  it("存在しないアカウントは失敗する", () => {
    expect(run(["--nickname", "いない"], "Another-pass-12345\n").status).toBe(1);
  });
});
