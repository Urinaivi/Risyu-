import { withTx } from "../db";
import { ApiError } from "../errors";
import { assertCurrentPassword } from "../auth/service";
import type { AuthUser } from "../auth/session";
import { BackupError, checkPassphrase, encryptBackup } from "./crypto";
import { collectData } from "./data";

// Vercel の関数が返せる大きさの上限（4.5MB）に収まる範囲で返す
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

/** 管理者だけ。パスワードの再入力が必要。暗号化したファイルの中身を返す（パスフレーズは保存しない） */
export async function exportBackup(
  admin: AuthUser,
  input: { password: string; passphrase: string },
): Promise<{ file: Buffer; filename: string; counts: Record<string, number> }> {
  if (admin.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  const problem = checkPassphrase(input.passphrase);
  if (problem) throw new ApiError("bad_request", problem);
  await assertCurrentPassword(admin, input.password);

  // 同じ時点のデータを、途中で変わらないように読み取る
  const data = await withTx((tx) => collectData(async (text, params) => tx.query(text, params), "export"), {
    repeatableRead: true,
  });
  let file: Buffer;
  try {
    file = await encryptBackup(data, input.passphrase);
  } catch (e) {
    if (e instanceof BackupError) throw new ApiError("bad_request", e.message);
    throw e;
  }
  if (file.length > MAX_RESPONSE_BYTES)
    throw new ApiError("bad_request", "データが大きいため、ここからは書き出せません。パソコンのバックアップ（DEPLOY.md）を使ってください");

  const jst = new Date(Date.now() + 9 * 3600_000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return { file, filename: `risyu-backup-${jst}.risyubak`, counts: data.counts };
}
