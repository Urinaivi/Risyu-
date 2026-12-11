// DBマイグレーションの実行スクリプト。
// - supabase/migrations/ の SQL を、ファイル名の順に1つずつ実行する。
// - 1ファイルは1つのトランザクション。失敗したら、そのファイルの変更は何も残らない。
// - 適用済みのファイルは、名前と内容のハッシュを記録する。内容が変わっていたらエラーにする。
// - 本番など、手元以外のDBに実行する場合は --production が必要。
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { pgConfig } from "./db-ssl.mjs";

const FILE_PATTERN = /^(\d{14})_([a-z0-9_]+)\.sql$/;
const LOCK_KEY = 4_815_162_342; // 同時実行を防ぐためのロック番号

export async function migrate(connectionString, options = {}) {
  const dir = options.dir ?? path.resolve("supabase/migrations");
  const log = options.log ?? (() => {});

  const names = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  for (const name of names) {
    if (!FILE_PATTERN.test(name)) {
      throw new Error(`マイグレーションのファイル名が不正です: ${name}`);
    }
  }
  const versions = names.map((n) => n.slice(0, 14));
  if (new Set(versions).size !== versions.length) {
    throw new Error("同じ番号のマイグレーションが複数あります");
  }

  const client = new pg.Client(pgConfig(connectionString));
  await client.connect();
  const applied = [];
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query("create schema if not exists app_internal");
    await client.query(`
      create table if not exists app_internal.migrations (
        version    text primary key,
        name       text not null,
        checksum   text not null,
        applied_at timestamptz not null default now()
      )`);

    const done = new Map(
      (
        await client.query(
          "select version, name, checksum from app_internal.migrations",
        )
      ).rows.map((r) => [r.version, r]),
    );

    for (const name of names) {
      const version = name.slice(0, 14);
      const sql = await readFile(path.join(dir, name), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const prev = done.get(version);
      if (prev) {
        if (prev.checksum !== checksum || prev.name !== name) {
          throw new Error(
            `適用済みのマイグレーションが変更されています: ${name}。` +
              "適用済みのファイルは編集せず、新しいファイルで変更してください。",
          );
        }
        continue;
      }
      log(`適用中: ${name}`);
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query(
          "insert into app_internal.migrations (version, name, checksum) values ($1, $2, $3)",
          [version, name, checksum],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`マイグレーションに失敗しました: ${name}\n${error.message}`);
      }
      applied.push(name);
    }
    return { applied };
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

export function isLocalDatabase(connectionString) {
  const host = new URL(connectionString).hostname;
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL が設定されていません。");
    process.exit(1);
  }
  const production = process.argv.includes("--production");
  if (!isLocalDatabase(url) && !production) {
    console.error(
      "手元以外のDBです。本番のDBに実行する場合だけ、--production を付けてください。",
    );
    process.exit(1);
  }
  console.log(`接続先: ${new URL(url).hostname}`);
  const { applied } = await migrate(url, { log: console.log });
  console.log(applied.length ? `${applied.length}件を適用しました。` : "適用するものはありません。");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
// 手元でスクリプトの場所を確認するための補助（読み込み時は何もしない）
export const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../supabase/migrations",
);
