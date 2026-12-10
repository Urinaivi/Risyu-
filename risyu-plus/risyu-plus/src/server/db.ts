import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { getEnv } from "./env";

// サーバー側だけで使うDB接続。ブラウザ側のコードからは読み込まない。
let pool: Pool | null = null;
let poolUrl: string | null = null;

function getPool(): Pool {
  const url = getEnv().databaseUrl;
  if (!pool || poolUrl !== url) {
    const local = /@(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url) || !url.includes("@");
    pool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
    // 待機中の接続がサーバー側から切られても、アプリ全体が落ちないようにする
    pool.on("error", (err: Error & { code?: string }) => {
      console.error("db pool error:", err.name, err.code ?? "");
    });
    poolUrl = url;
  }
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

export type Tx = {
  query: <T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => Promise<T[]>;
};

export async function withTx<R>(
  fn: (tx: Tx) => Promise<R>,
  opts: { repeatableRead?: boolean } = {},
): Promise<R> {
  const client: PoolClient = await getPool().connect();
  try {
    await client.query(opts.repeatableRead ? "begin isolation level repeatable read" : "begin");
    const tx: Tx = {
      query: async <T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) =>
        (await client.query<T>(text, params)).rows,
    };
    const result = await fn(tx);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // 接続が壊れている場合は元のエラーを優先する
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    poolUrl = null;
    await p.end();
  }
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string };
  return e?.code === "23505" && (constraint === undefined || e.constraint === constraint);
}
