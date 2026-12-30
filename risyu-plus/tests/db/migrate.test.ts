import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isLocalDatabase, migrate, migrationsDir } from "../../scripts/migrate.mjs";
import { createTestDatabase, type TestDatabase } from "./helpers";

describe("マイグレーション", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it("空のDBに適用でき、2回目は何も適用しない", async () => {
    const first = await migrate(db.url, { dir: migrationsDir });
    expect(first.applied.length).toBeGreaterThan(0);
    const second = await migrate(db.url, { dir: migrationsDir });
    expect(second.applied).toEqual([]);
    const rows = await db.query("select version from app_internal.migrations");
    expect(rows.rowCount).toBe(first.applied.length);
  });

  it("updated_at が更新のたびに自動で変わる", async () => {
    await db.query(
      "create table t_touch (id int primary key, updated_at timestamptz not null default '2020-01-01')",
    );
    await db.query(
      "create trigger touch before update on t_touch for each row execute function public.set_updated_at()",
    );
    await db.query("insert into t_touch (id) values (1)");
    await db.query("update t_touch set id = 1 where id = 1");
    const { rows } = await db.query("select updated_at > '2025-01-01' as moved from t_touch");
    expect(rows[0].moved).toBe(true);
  });
});

describe("マイグレーションの安全装置", () => {
  let db: TestDatabase;
  let dir: string;
  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(path.join(os.tmpdir(), "risyu-mig-"));
  });
  afterAll(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it("失敗したファイルは、何も保存されない", async () => {
    await writeFile(
      path.join(dir, "20261202000001_bad.sql"),
      "create table should_not_exist (id int); select 1/0;",
    );
    await expect(migrate(db.url, { dir })).rejects.toThrow("マイグレーションに失敗しました");
    const t = await db.query("select to_regclass('public.should_not_exist') as t");
    expect(t.rows[0].t).toBeNull();
    const m = await db.query("select count(*)::int as n from app_internal.migrations");
    expect(m.rows[0].n).toBe(0);
  });

  it("適用済みのファイルを書き換えるとエラーになる", async () => {
    const file = path.join(dir, "20261202000001_bad.sql");
    await writeFile(file, "create table ok_table (id int);");
    await migrate(db.url, { dir });
    await writeFile(file, "create table ok_table (id int, extra int);");
    await expect(migrate(db.url, { dir })).rejects.toThrow("変更されています");
  });

  it("不正なファイル名と、同じ番号の重複を拒否する", async () => {
    const d2 = await mkdtemp(path.join(os.tmpdir(), "risyu-mig-"));
    try {
      await writeFile(path.join(d2, "bad-name.sql"), "select 1;");
      await expect(migrate(db.url, { dir: d2 })).rejects.toThrow("ファイル名が不正");
      await rm(path.join(d2, "bad-name.sql"));
      await writeFile(path.join(d2, "20261202000009_a.sql"), "select 1;");
      await writeFile(path.join(d2, "20261202000009_b.sql"), "select 1;");
      await expect(migrate(db.url, { dir: d2 })).rejects.toThrow("同じ番号");
    } finally {
      await rm(d2, { recursive: true, force: true });
    }
  });
});

describe("接続先の判定", () => {
  it("手元のDBだけを手元と判定する", () => {
    expect(isLocalDatabase("postgres://u@127.0.0.1:5432/x")).toBe(true);
    expect(isLocalDatabase("postgres://u@localhost/x")).toBe(true);
    expect(isLocalDatabase("postgres://u:p@db.abcd.supabase.co:5432/postgres")).toBe(false);
  });
});
