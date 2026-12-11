// バックアップから戻す。戻し先は「マイグレーションだけ実行した、空のDB」でなければならない（データがあれば止まる）。
//   npm run restore -- --file backups/xxx.risyubak                （手元のテスト用DBへ）
//   npm run restore -- --file backups/xxx.risyubak --production   （手元以外のDB。DBの名前の入力で確認する）
// まず、本番ではない試験用のDB（Supabase の2つ目のプロジェクトなど）で、戻せることを確認してから使うこと。
// アプリ内の書き出し（export）から戻した場合は、ログインのパスワードが使えない状態になる。
// そのあと npm run reset-password で決め直す。
import { readFileSync } from "node:fs";
import pg from "pg";
import { BackupError, decryptBackup } from "../src/server/backup/crypto";
import { assertBackupData, restoreData } from "../src/server/backup/data";
import { isLocalDatabase } from "./migrate.mjs";
import { pgConfig } from "./db-ssl.mjs";
import { readLine } from "./prompt";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL が設定されていません（.env.local を確認してください）");
  const file = arg("file");
  if (!file) throw new Error("--file でバックアップファイルを指定してください");
  const local = isLocalDatabase(url);
  if (!local && !process.argv.includes("--production"))
    throw new Error("手元以外のDBに戻そうとしています。意図している場合だけ --production を付けて実行してください。");

  const host = new URL(url).hostname;
  const pass = await readLine("バックアップ用のパスフレーズ: ", true);
  let data: unknown;
  try {
    data = await decryptBackup(readFileSync(file), pass);
  } catch (e) {
    if (e instanceof BackupError) throw e;
    throw new Error("バックアップファイルを読み込めませんでした");
  }
  assertBackupData(data);
  const when = new Date(data.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  console.log(`\nバックアップの種類: ${data.mode === "full" ? "完全バックアップ（PC）" : "アプリ内の書き出し"} / 作成: ${when}（日本時間）`);
  console.log("件数: " + Object.entries(data.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(" / "));
  console.log(`戻し先: ${host}${local ? "（手元）" : ""}`);

  if (!local) {
    const typed = await readLine(`\n本当に、この接続先に戻しますか？ 確認のため、戻し先の名前「${host}」をそのまま入力してください: `);
    if (typed.trim() !== host) throw new Error("入力が一致しないため、中止しました（何も変更していません）");
  }

  const client = new pg.Client(pgConfig(url));
  await client.connect();
  try {
    await client.query("begin");
    const restored = await restoreData(async (t, p) => (await client.query(t, p)).rows, data);
    await client.query("commit");
    console.log("\n復元しました: " + Object.entries(restored).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(" / "));
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
  if (data.mode === "export") {
    console.log("\n次の手順：ログイン用のパスワードは含まれていないので、決め直してください。");
    console.log("  npm run reset-password -- --nickname （管理者のニックネーム） --new-recovery-key --production");
    console.log("  （彼氏のパスワードも同じ方法で決め直せます）");
  }
}

main().catch((e) => {
  console.error("失敗しました：", e instanceof Error ? e.message : "不明なエラー");
  process.exit(1);
});
