import { z } from "zod";
import {
  createLetter, editLetter, getLetter, hideLetter, letterCounts, listLetters, LETTER_TYPES, markRead, markResolutionsSeen,
  resolveLetter, unresolveLetter, type LetterView,
} from "../letters/service";
import { ApiError } from "../errors";
import { api, json, readJson, requireSession } from "../http";

const clean = (s: string) => s.replace(/\r\n?/g, "\n");
const noCtl = (s: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const letterBody = z.object({
  type: z.enum(LETTER_TYPES, { error: "種類を選んでください" }),
  title: z.string({ error: "題名を入力してください" }).transform((s) => s.trim())
    .pipe(z.string().min(1, "題名を入力してください").max(50, "題名は50文字以内にしてください").refine(noCtl, "使えない文字が含まれています")),
  body: z.string({ error: "本文を入力してください" }).transform((s) => clean(s).trim())
    .pipe(z.string().min(1, "本文を入力してください").max(1000, "本文は1000文字以内にしてください").refine(noCtl, "使えない文字が含まれています")),
});
type Ctx = { params: Promise<{ id: string }> };

export const letterListHandler = api(async (req) => {
  const s = await requireSession(req);
  const v = new URL(req.url).searchParams.get("view") ?? "open";
  if (!["open", "resolved", "hidden"].includes(v)) throw new ApiError("bad_request", "表示の指定が正しくありません");
  if (v === "hidden" && s.user.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  const [letters, counts] = await Promise.all([listLetters(s.user, v as LetterView), letterCounts(s.user)]);
  return json({ letters, ...counts, role: s.user.role });
});
export const letterCountsHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await letterCounts(s.user));
});
export const letterCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  return json({ letter: await createLetter(s.user, await readJson(req, letterBody)) }, 201);
});
export const letterGetHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req);
  return json({ letter: await getLetter(s.user, (await ctx.params).id) });
});
export const letterEditHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, letterBody);
  return json({ letter: await editLetter(s.user, (await ctx.params).id, b) });
});
const action = (fn: typeof markRead) =>
  api<Ctx>(async (req, ctx) => {
    const s = await requireSession(req, { write: true });
    return json({ letter: await fn(s.user, (await ctx.params).id) });
  });
export const letterReadHandler = action(markRead);
export const letterResolveHandler = action(resolveLetter);
export const letterUnresolveHandler = action(unresolveLetter);
export const letterHideHandler = action(hideLetter);
export const resolutionsSeenHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  return json({ marked: await markResolutionsSeen(s.user) });
});
