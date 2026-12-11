// 自分のPCから実行する「完全バックアップ」。
//   npm run backup                 （.env.local の DATABASE_URL のDBを、backups フォルダへ保存）
//   npm run backup -- --out 場所    （保存先のフォルダを変える）
// 中身：アプリ内の書き出しと同じデータに加えて、ログイン用パスワードのハッシュ・復旧キーのハッシュ・招待も入る。
// 全部まとめて AES-256-GCM で暗号化する。パスフレーズはどこにも保存されない（忘れると開けない）。
// DBは読み取り専用で開くだけで、何も変更しない。
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { decryptBackup, encryptBackup, checkPassphrase } from "../src/server/backup/crypto";
import { collectData, type BackupData } from "../src/server/backup/data";
import { pgConfig } from "./db-ssl.mjs";
import { readLine } from "./prompt";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL が設定されていません（.env.local を確認してください）");
  console.log(`バックアップ元: ${new URL(url).hostname}`);

  const pass = await readLine("バックアップ用のパスフレーズ（12文字以上）: ", true);
  const problem = checkPassphrase(pass);
  if (problem) throw new Error(problem);
  if ((await readLine("もう一度入力: ", true)) !== pass) throw new Error("2回の入力が一致しません");

  const client = new pg.Client(pgConfig(url));
  await client.connect();
  let data: BackupData;
  try {
    await client.query("begin isolation level repeatable read read only");
    data = await collectData(async (t, p) => (await client.query(t, p)).rows, "full");
    await client.query("commit");
  } finally {
    await client.end();
  }

  const file = await encryptBackup(data, pass);
  const dir = path.resolve(arg("out") ?? "backups");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const target = path.join(dir, `risyu-full-${stamp}.risyubak`);
  writeFileSync(target, file, { mode: 0o600, flag: "wx" });

  // 書いたファイルを読み直して、パスフレーズで開けて件数が合うことを確認する
  const check = (await decryptBackup(readFileSync(target), pass)) as BackupData;
  const same = JSON.stringify(check.counts) === JSON.stringify(data.counts);
  if (!same) throw new Error("書き出したファイルの確認に失敗しました。もう一度実行してください");

  console.log("\nバックアップを保存しました（暗号化・確認済み）:");
  console.log(`  ${target}`);
  console.log("件数: " + Object.entries(data.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(" / "));
  console.log("\n※ このファイルは、必ず別の場所（外付けHDD・クラウドなど）にもコピーして保管してください。");
  console.log("※ パスフレーズを忘れると、このファイルは誰にも開けません。");
}

main().catch((e) => {
  console.error("失敗しました：", e instanceof Error ? e.message : "不明なエラー");
  process.exit(1);
});
