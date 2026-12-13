import { z } from "zod";
import { changePassword, getAvatarBytes, getProfile, updateProfile, updateSettings } from "../me/service";
import { ApiError } from "../errors";
import { api, json, readJson, requireSession } from "../http";

const nickname = z.string({ error: "ニックネームを入力してください" }).transform((s) => s.trim()).pipe(
  z.string().min(1, "ニックネームを入力してください").max(20, "ニックネームは20文字以内にしてください")
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "ニックネームに使えない文字が含まれています"),
);
const password = z.string({ error: "パスワードを入力してください" }).min(1, "パスワードを入力してください").max(1000);

export const profileGetHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getProfile(s.user));
});
export const profileUpdateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  // 画像は縮小後で100KB以下。base64で約137KBなので、リクエスト全体の上限を超えない範囲で受け取る
  const b = await readJson(req, z.object({ nickname: nickname.optional(), avatar: z.string().max(140_000).nullable().optional() }), 150_000);
  return json(await updateProfile(s.user, b));
});
export const passwordHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ currentPassword: password, newPassword: password }));
  await changePassword(s.user, s.tokenHash, b);
  return json({ ok: true });
});
export const settingsHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(
    req,
    z.object({
      theme: z.enum(["light", "dark"], { error: "表示設定が正しくありません" }).optional(),
      themeColor: z
        .union([z.string().transform((v) => v.toLowerCase()).pipe(z.string().regex(/^#[0-9a-f]{6}$/, "色の形式が正しくありません")), z.null()])
        .optional(),
    }),
  );
  if (b.theme === undefined && b.themeColor === undefined) throw new ApiError("bad_request", "変更する内容がありません");
  return json(await updateSettings(s.user, b));
});

/** アイコン画像。ログインしている人だけが見られる。URLに版（?v=）が付くので、長くキャッシュしてよい */
export const avatarHandler = (id: string) =>
  api(async (req) => {
    await requireSession(req);
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError("not_found", "見つかりません");
    const bytes = await getAvatarBytes(id);
    if (!bytes) throw new ApiError("not_found", "見つかりません");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
