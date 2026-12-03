import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../../scripts/migrate.mjs";
import { createTestDatabase, type TestDatabase } from "./helpers";

let db: TestDatabase;
const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres";

beforeAll(async () => {
  db = await createTestDatabase();
  // Supabase にある「ブラウザ向け」の役割を、テストDBでも再現する
  const c = new pg.Client({ connectionString: ADMIN });
  await c.connect();
  for (const r of ["anon", "authenticated"]) {
    await c.query(`do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin; end if; end $$`);
  }
  await c.end();
  await db.query("grant usage on schema public to anon, authenticated");
  await migrate(db.url, { log: () => undefined });
});
afterAll(async () => { await db.drop(); });

describe("DBのセキュリティ設定", () => {
  it("public のすべてのテーブルでRLSが有効", async () => {
    const r = await db.query(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`);
    expect(r.rows).toEqual([]);
    const all = await db.query(`select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`);
    expect(all.rows[0].n).toBeGreaterThanOrEqual(6);
  });

  it("anon / authenticated には、テーブルへの権限が何もない（今あるものも、今後作るものも）", async () => {
    await db.query("create table public.future_table (id int)");
    const r = await db.query(`select c.relname, r.rolname,
        has_table_privilege(r.rolname, c.oid, 'select,insert,update,delete') as any_priv
      from pg_class c join pg_namespace n on n.oid=c.relnamespace, pg_roles r
      where n.nspname='public' and c.relkind='r' and r.rolname in ('anon','authenticated')`);
    expect(r.rows.filter((x) => x.any_priv)).toEqual([]);
    expect(r.rows.length).toBeGreaterThan(10);
  });

  it("anon として実際に読み書きしようとすると拒否される", async () => {
    const url = new URL(db.url);
    const c = new pg.Client({ connectionString: url.toString() });
    await c.connect();
    await c.query("set role anon");
    await expect(c.query("select * from public.users")).rejects.toThrow(/permission denied/);
    await expect(c.query("select * from public.sessions")).rejects.toThrow(/permission denied/);
    await expect(c.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('a','a','admin','$argon2id$x')")).rejects.toThrow(/permission denied/);
    await c.end();
  });

  it("ユーザー制約：役割は各1名、ニックネームは重複不可、password_hash は argon2id 形式のみ", async () => {
    await db.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('a','a','admin','$argon2id$x')");
    await expect(db.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('b','b','admin','$argon2id$x')")).rejects.toThrow();
    await db.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('b','b','member','$argon2id$x')");
    await expect(db.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('c','c','member','$argon2id$x')")).rejects.toThrow();
    await expect(db.query("update public.users set password_hash='plain' where role='admin'")).rejects.toThrow();
    await expect(db.query("insert into public.users (nickname,nickname_key,role,password_hash) values ('d','d','owner','$argon2id$x')")).rejects.toThrow();
  });

  it("復旧キーは管理者の1件だけ", async () => {
    const member = (await db.query("select id from public.users where role='member'")).rows[0].id;
    await expect(db.query("insert into public.recovery_credentials (user_id,key_hash) values ($1,'$argon2id$x')", [member])).rejects.toThrow();
    const admin = (await db.query("select id from public.users where role='admin'")).rows[0].id;
    await db.query("insert into public.recovery_credentials (user_id,key_hash) values ($1,'$argon2id$x')", [admin]);
    await expect(db.query("insert into public.recovery_credentials (id,user_id,key_hash) values (false,$1,'$argon2id$x')", [admin])).rejects.toThrow();
  });
});
