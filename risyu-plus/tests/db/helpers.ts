import { randomBytes } from "node:crypto";
import pg from "pg";
import { isLocalDatabase } from "../../scripts/migrate.mjs";

// テストは、手元のテスト用DBだけを使う。本番のDBには接続しない。
const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres";

export type TestDatabase = {
  url: string;
  query: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
  drop: () => Promise<void>;
};

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!isLocalDatabase(ADMIN_URL)) {
    throw new Error("TEST_DATABASE_URL は手元のDBを指定してください");
  }
  const name = `risyu_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
  pool.on("error", () => undefined); // 後片付け中の切断は無視する

  return {
    url: url.toString(),
    query: (sql, params) => pool.query(sql, params),
    drop: async () => {
      await pool.end();
      const c = new pg.Client({ connectionString: ADMIN_URL });
      await c.connect();
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    },
  };
}
