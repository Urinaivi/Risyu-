import { z } from "zod";
import { isValidDate } from "../../lib/date";
import {
  createMemo, createPeriod, setPeriodDay, createSpotting, deleteMemo, deletePeriod, deleteSpotting,
  getCalendar, getCycle, updateMemo, updatePeriod,
} from "../calendar/service";
import { api, json, readJson, requireSession } from "../http";

const date = z
  .string({ error: "日付を入力してください" })
  .refine(isValidDate, "日付が正しくありません");
const body = z.string({ error: "メモを入力してください" }).max(1000, "メモは100文字以内にしてください");
const version = z.number({ error: "画面を読み込み直してください" }).int().min(1);
type Ctx = { params: Promise<{ id: string }> };

export const calendarHandler = api(async (req) => {
  const s = await requireSession(req);
  const month = new URL(req.url).searchParams.get("month") ?? "";
  return json(await getCalendar(s.user, month));
});
export const cycleHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getCycle(s.user));
});

export const memoCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ date, body }));
  return json({ memo: await createMemo(s.user, b) }, 201);
});
export const memoUpdateHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ body, expectedVersion: version }));
  return json({ memo: await updateMemo(s.user, (await ctx.params).id, b) });
});
export const memoDeleteHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await deleteMemo(s.user, (await ctx.params).id);
  return json({ ok: true });
});

const endDate = date.nullable();
export const periodCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ start: date, end: endDate.default(null) }));
  return json({ period: await createPeriod(s.user, b) }, 201);
});
export const periodUpdateHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ start: date, end: endDate, expectedVersion: version }));
  return json({ period: await updatePeriod(s.user, (await ctx.params).id, b) });
});
export const periodDeleteHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await deletePeriod(s.user, (await ctx.params).id);
  return json({ ok: true });
});

export const spottingCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ date }));
  return json({ spotting: await createSpotting(s.user, b) }, 201);
});
export const spottingDeleteHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await deleteSpotting(s.user, (await ctx.params).id);
  return json({ ok: true });
});

export const periodDayHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    date, on: z.boolean(),
    flow: z.enum(["heavy", "normal", "light"]).nullable().optional(),
    irritability: z.number().int().min(0).max(100).nullable().optional(),
    symptoms: z.array(z.enum(["headache", "cramps", "backache", "tired"])).max(4).optional(),
  }));
  await setPeriodDay(s.user, b);
  return json({ ok: true });
});
