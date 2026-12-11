// Node.js を入れられない人のために、マイグレーション全部を1つの SQL にまとめる。
// Supabase の「SQL Editor」に貼って実行すると、npm run db:migrate と同じ結果になる
// （適用済みの記録も同じ形で残すので、あとから npm run db:migrate を使っても矛盾しない）。
//   node scripts/build-setup-sql.mjs         … supabase/setup-all-in-one.sql を作り直す
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUTPUT = path.join(root, "supabase/setup-all-in-one.sql");

export async function buildSetupSql() {
  const dir = path.join(root, "supabase/migrations");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  const parts = [
    "-- Risyu+ の初期セットアップ（自動生成。編集しないでください）",
    "-- 使い方：Supabase の SQL Editor に、このファイルの中身を全部貼って Run を押す。",
    "-- 空のDBに1回だけ実行します。途中で失敗したら、全部取り消されます。",
    "begin;",
    "create schema if not exists app_internal;",
    `create table if not exists app_internal.migrations (
  version    text primary key,
  name       text not null,
  checksum   text not null,
  applied_at timestamptz not null default now()
);`,
  ];
  for (const name of names) {
    const sql = await readFile(path.join(dir, name), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    parts.push(`\n-- ===== ${name} =====`, sql.trimEnd(), `insert into app_internal.migrations (version, name, checksum) values ('${name.slice(0, 14)}', '${name}', '${checksum}');`);
  }
  parts.push("\ncommit;", "");
  return parts.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeFile(OUTPUT, await buildSetupSql());
  console.log("作成しました: supabase/setup-all-in-one.sql");
}
