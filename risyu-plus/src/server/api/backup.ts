import { z } from "zod";
import { exportBackup } from "../backup/service";
import { api, readJson, requireSession } from "../http";

const body = z.object({
  password: z.string({ error: "パスワードを入力してください" }).min(1, "パスワードを入力してください").max(1000),
  passphrase: z.string({ error: "バックアップ用のパスフレーズを入力してください" }).min(1, "バックアップ用のパスフレーズを入力してください").max(1000),
});

export const backupExportHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, admin: true });
  const b = await readJson(req, body);
  const r = await exportBackup(s.user, b);
  return new Response(new Uint8Array(r.file), {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${r.filename}"`,
      "X-Backup-Filename": r.filename,
    },
  });
});

