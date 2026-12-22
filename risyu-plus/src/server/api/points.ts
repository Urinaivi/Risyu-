import { z } from "zod";
import {
  adminOverview, adminClears, approveProposal, createCatalogItem, deleteCatalogItem, rejectProposal, updateCatalogItem,
} from "../points/admin";
import { adminSetClear, getHome, getLedger, getWeekBonus, setGoal, setTodayClear, setWeekBonus, setWeekClear } from "../points/service";
import {
  approveRequest, cancelTicket, createProposal, exchange, getInbox, getTicket, listCatalog, listTickets, readNotice,
  requestUse, withdrawRequest,
} from "../points/tickets";
import type { AuthUser } from "../auth/session";
import { api, json, readJson, requireSession } from "../http";

type Ctx = { params: Promise<{ id: string }> };
const noCtl = (s: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const text = (label: string, max: number) =>
  z.string({ error: `${label}を入力してください` }).transform((s) => s.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1, `${label}を入力してください`).max(max, `${label}は${max}文字以内にしてください`).refine(noCtl, "使えない文字が含まれています"));

/** ホーム画面の内容に、承認待ちの申請とお知らせを添える */
async function homeWithInbox(user: AuthUser) {
  const [home, inbox] = await Promise.all([getHome(user), getInbox(user)]);
  return { ...home, inbox };
}

const limit = (label: string) =>
  z.preprocess((v) => (v === "" ? null : v),
    z.number({ error: `${label}は数字で入力してください` }).int(`${label}は整数（円）で入力してください`)
      .min(1, `${label}は1円以上にしてください`).max(100_000_000, `${label}が大きすぎます`).nullable()).default(null);

export const pointsHomeHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await homeWithInbox(s.user));
});
export const pointsLedgerHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getLedger(s.user));
});
export const pointsGoalHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ dailyLimit: limit("1日の上限"), weeklyLimit: limit("1週間の上限") }));
  await setGoal(s.user, b);
  return json(await homeWithInbox(s.user), 201);
});
export const pointsWeekClearHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ weekStart: z.string({ error: "週を選んでください" }), cleared: z.boolean({ error: "クリアか取り消しかを指定してください" }) }));
  await setWeekClear(s.user, b.weekStart, b.cleared);
  return json(await homeWithInbox(s.user));
});
export const pointsWeekBonusHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  const b = await readJson(req, z.object({ points: z.number({ error: "ポイントは数字で入力してください" }).int("ポイントは整数で入力してください").min(0, "0以上にしてください").max(100000, "大きすぎます") }));
  return json({ weekBonus: await setWeekBonus(s.user, b.points) });
});
export const pointsWeekBonusGetHandler = api(async (req) => {
  await requireSession(req, { pointsAdmin: true });
  return json({ weekBonus: await getWeekBonus() });
});
export const pointsClearHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ cleared: z.boolean({ error: "クリアか取り消しかを指定してください" }) }));
  await setTodayClear(s.user, b.cleared);
  return json(await homeWithInbox(s.user));
});

// ---------- ご褒美券 ----------
export const pointsCatalogHandler = api(async (req) => {
  await requireSession(req);
  return json(await listCatalog());
});
export const pointsTicketsHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await listTickets(s.user));
});
export const pointsTicketGetHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req);
  return json({ ticket: await getTicket(s.user, (await ctx.params).id) });
});
export const pointsExchangeHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    catalogId: z.string({ error: "ご褒美券を選んでください" }),
    expectedCost: z.number({ error: "必要ポイントが正しくありません" }).int(),
    requestId: z.string({ error: "もう一度お試しください" }),
  }));
  return json(await exchange(s.user, b), 201);
});
export const pointsTicketCancelHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  return json(await cancelTicket(s.user, (await ctx.params).id));
});
export const pointsTicketRequestHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ desiredOn: z.string({ error: "使用希望日を選んでください" }) }));
  return json({ ticket: await requestUse(s.user, (await ctx.params).id, b.desiredOn) });
});
export const pointsTicketWithdrawHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  return json({ ticket: await withdrawRequest(s.user, (await ctx.params).id) });
});
export const pointsRequestApproveHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  return json(await approveRequest(s.user, (await ctx.params).id));
});
export const pointsNoticeReadHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  await readNotice(s.user, (await ctx.params).id);
  return json({ ok: true });
});
export const pointsProposalHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    name: text("ご褒美券の名前", 30),
    description: text("ご褒美の内容", 300),
    amount: z.preprocess((v) => (v === "" ? null : v),
      z.number({ error: "金額は数字で入力してください" }).int("金額は整数（円）で入力してください").min(0, "金額は0円以上にしてください").max(10_000_000, "金額が大きすぎます").nullable()).default(null),
  }));
  await createProposal(s.user, b);
  return json({ ok: true }, 201);
});

// ---------- 管理者（ご褒美管理者） ----------
const costField = z.number({ error: "必要なポイントは数字で入力してください" }).int("必要なポイントは整数で入力してください")
  .min(1, "必要なポイントは1以上にしてください").max(1_000_000, "必要なポイントが大きすぎます");
const itemBody = z.object({
  name: text("ご褒美券の名前", 30), description: text("ご褒美の内容", 300), cost: costField,
  released: z.boolean({ error: "公開するかどうかを指定してください" }),
});
export const pointsAdminHandler = api(async (req) => {
  const s = await requireSession(req, { pointsAdmin: true });
  return json(await adminOverview(s.user));
});
export const pointsAdminCatalogCreateHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  return json({ item: await createCatalogItem(s.user, await readJson(req, itemBody)) }, 201);
});
export const pointsAdminCatalogItemHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  const id = (await ctx.params).id;
  if (req.method === "DELETE") { await deleteCatalogItem(s.user, id); return json({ ok: true }); }
  return json({ item: await updateCatalogItem(s.user, id, await readJson(req, itemBody)) });
});
export const pointsAdminApproveHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  const b = await readJson(req, z.object({ name: text("ご褒美券の名前", 30), description: text("ご褒美の内容", 300), cost: costField }));
  return json({ item: await approveProposal(s.user, (await ctx.params).id, b) });
});
export const pointsAdminRejectHandler = api<Ctx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  await rejectProposal(s.user, (await ctx.params).id);
  return json({ ok: true });
});
export const pointsAdminClearsHandler = api(async (req) => {
  const s = await requireSession(req, { pointsAdmin: true });
  return json(await adminClears(s.user));
});
export const pointsAdminClearSetHandler = api(async (req) => {
  const s = await requireSession(req, { write: true, pointsAdmin: true });
  const b = await readJson(req, z.object({
    userId: z.string({ error: "対象の人を選んでください" }), day: z.string({ error: "日付を選んでください" }),
    cleared: z.boolean({ error: "クリアかどうかを指定してください" }),
  }));
  await adminSetClear(s.user, b.userId, b.day, b.cleared);
  return json(await adminClears(s.user));
});
