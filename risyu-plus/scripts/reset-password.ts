// 緊急用：パスワードも復旧キーも失ったときに、自分のPCから実行してパスワードを再設定する。
//   npm run reset-password -- --nickname りな            （手元のテストDB）
//   npm run reset-password -- --nickname りな --production （本番DB：.env.local の DATABASE_URL を使う）
// 新しいパスワードは画面に表示されない入力で受け取る。実行すると、全員のログインが無効になる。
import { stdin, stdout } from "node:process";
import pg from "pg";
import { generateRecoveryKey, normalizeCode } from "../src/server/auth/codes";
import { checkPasswordPolicy, hashSecret } from "../src/server/auth/password";
import { isLocalDatabase } from "./migrate.mjs";
import { pgConfig } from "./db-ssl.mjs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function readHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY) {
    // 自動テスト用：パイプ経由なら1行読む
    const chunks: Buffer[] = [];
    for await (const c of stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0];
  }
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let value = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          return resolve(value);
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f" || c === "\b") value = [...value].slice(0, -1).join("");
        else value += c;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL が設定されていません（.env.local を確認してください）");
  if (!isLocalDatabase(url) && !flag("production")) {
    throw new Error("本番のDBに接続しようとしています。意図している場合だけ --production を付けて実行してください。");
  }
  const nickname = arg("nickname");
  if (!nickname) throw new Error("--nickname でアカウントのニックネームを指定してください");

  const first = await readHidden("新しいパスワード: ");
  const problem = checkPasswordPolicy(first, nickname);
  if (problem) throw new Error(problem);
  if (stdin.isTTY) {
    const second = await readHidden("もう一度入力: ");
    if (first !== second) throw new Error("2回の入力が一致しません");
  }

  const hash = await hashSecret(first);
  const newKey = flag("new-recovery-key") ? generateRecoveryKey() : null;
  const keyHash = newKey ? await hashSecret(normalizeCode(newKey)) : null;

  const client = new pg.Client(pgConfig(url));
  await client.connect();
  try {
    await client.query("begin");
    const key = nickname.normalize("NFKC").trim().toLowerCase();
    const r = await client.query(`update public.users set password_hash = $2 where nickname_key = $1 returning id, role`, [key, hash]);
    if (r.rowCount === 0) throw new Error("そのニックネームのアカウントが見つかりません");
    await client.query(`delete from public.sessions`);
    await client.query(`delete from public.login_attempts`);
    if (keyHash) {
      if (r.rows[0].role !== "admin") throw new Error("復旧キーは管理者のアカウントにだけ作れます");
      // 復旧キーが1件もない状態（バックアップから戻した直後など）でも作れるようにする
      await client.query(
        `insert into public.recovery_credentials (user_id, key_hash) values ($1, $2)
           on conflict (id) do update set user_id = excluded.user_id, key_hash = excluded.key_hash`,
        [r.rows[0].id, keyHash],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
  console.log("パスワードを再設定しました。全員のログインを解除しました。");
  if (newKey) console.log(`新しい復旧キー（この画面でしか表示されません。安全な場所に保管してください）:\n  ${newKey}`);
}

main().catch((e) => {
  console.error("失敗しました：", e instanceof Error ? e.message : "不明なエラー");
  process.exit(1);
});
