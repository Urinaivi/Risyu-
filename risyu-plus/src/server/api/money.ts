import { z } from "zod";
import { MONEY_MESSAGE, notifyOthers } from "../push/service";
import { GAS_LIMITS, parseTenths } from "../../lib/money-calc";
import { ApiError } from "../errors";
import { offsetsOfDebt } from "../money/offsets";
import { api, json, readJson, requireSession } from "../http";
import {
  addPayment, createDebt, deleteDebt, getDebt, getPartner, getGasSettings, getSummary, listDebts, putGasSettings,
  updateDebt, voidPayment, type EntryInput, type ListView,
} from "../money/service";

// ---------- 入力の検証 ----------
const date = z
  .string({ error: "日付を入力してください" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日付の形式が正しくありません")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "2000-01-01" && s <= "2100-12-31";
  }, "日付が正しくありません");

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻の形式が正しくありません").nullable().default(null);

const yen = (label: string, min = 1) =>
  z.number({ error: `${label}を整数で入力してください` })
    .int(`${label}は整数で入力してください`)
    .min(min, `${label}は${min.toLocaleString("ja-JP")}円以上にしてください`)
    .max(1_000_000_000, `${label}は10億円以下にしてください`);

const side = z.enum(["me", "partner"], { error: "選択が正しくありません" });

const tenths = (label: string, max: number) =>
  z.string({ error: `${label}を入力してください` }).transform((s, ctx) => {
    const v = parseTenths(s, max);
    if (v === null) {
      ctx.addIssue({ code: "custom", message: `${label}は0より大きく${max.toLocaleString("ja-JP")}以下、小数第1位までで入力してください` });
      return z.NEVER;
    }
    return v;
  });

const entry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("manual"), occurredOn: date, occurredTime: time, debtorSide: side,
    totalPaid: yen("支払総額"), amount: yen("支払う額"),
  }),
  z.object({
    kind: z.literal("gas"), occurredOn: date, occurredTime: time, accountantSide: side,
    bearer: z.enum(["accountant", "other"], { error: "端数の負担者を選んでください" }),
    distance: tenths("距離", GAS_LIMITS.distanceKm),
    efficiency: tenths("燃費", GAS_LIMITS.kmPerLiter),
    price: tenths("単価", GAS_LIMITS.yenPerLiter),
  }),
  z.object({
    kind: z.literal("split"), occurredOn: date, occurredTime: time,
    myAmount: yen("あなたの会計額", 0), partnerAmount: yen("相手の会計額", 0), bearerSide: side,
  }),
]);

function toEntryInput(e: z.infer<typeof entry>): EntryInput {
  if (e.kind === "gas") {
    return {
      kind: "gas", occurredOn: e.occurredOn, occurredTime: e.occurredTime, accountantSide: e.accountantSide, bearer: e.bearer,
      distanceTenths: e.distance, efficiencyTenths: e.efficiency, priceTenths: e.price,
    };
  }
  return e;
}

const title = z.string({ error: "項目名を入力してください" }).transform((s) => s.trim())
  .pipe(z.string().min(1, "項目名を入力してください").max(50, "項目名は50文字以内にしてください"));
const memo = z.string().max(200, "メモは200文字以内にしてください").default("");
const uuid = z.string().uuid();

function idemKey(req: Request): string {
  const k = req.headers.get("idempotency-key") ?? "";
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) throw new ApiError("bad_request", "送信の識別キーがありません。画面を読み込み直してください");
  return k;
}

async function idParam(ctx: { params: Promise<{ id: string }> } | undefined): Promise<string> {
  const id = ctx ? (await ctx.params).id : "";
  if (!uuid.safeParse(id).success) throw new ApiError("not_found", "記録が見つかりません");
  return id;
}

type IdCtx = { params: Promise<{ id: string }> };

const send = (r: { status: number; body: Record<string, unknown> }) => json(r.body, r.status);
/** 登録が成功したとき（201）だけ、相手に通知する。通知の失敗は無視される */
async function sendAndNotify(r: { status: number; body: Record<string, unknown>; replayed?: boolean }, me: string, what: string): Promise<Response> {
  if (r.status === 201 && !r.replayed) await notifyOthers(me, "money", MONEY_MESSAGE(what));
  return send(r);
}

// ---------- ハンドラ ----------
export const listDebtsHandler = api(async (req) => {
  const s = await requireSession(req);
  const raw = new URL(req.url).searchParams.get("view") ?? "open";
  if (!["open", "settled", "deleted"].includes(raw)) throw new ApiError("bad_request", "表示の指定が正しくありません");
  const [list, summary] = await Promise.all([listDebts(raw as ListView), getSummary(s.user.id)]);
  return json({ ...list, summary, me: { id: s.user.id, nickname: s.user.nickname } });
});

export const createDebtHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const key = idemKey(req);
  const body = await readJson(req, z.object({ title, memo, entry }));
  return sendAndNotify(await createDebt(s.user.id, key, `POST /debts ${JSON.stringify(body)}`, {
    title: body.title, memo: body.memo, entry: toEntryInput(body.entry),
  }), s.user.id, "お金の記録が追加されました");
});

export const getDebtHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req);
  const id = await idParam(ctx);
  const [d, summary, offsets] = await Promise.all([getDebt(id), getSummary(s.user.id), offsetsOfDebt(id)]);
  return json({ ...d, offsets, me: { id: s.user.id, nickname: s.user.nickname }, moneyVersion: summary.version });
});

export const updateDebtHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const id = await idParam(ctx);
  const body = await readJson(req, z.object({
    expectedVersion: z.number().int().min(1), title, memo, entry: entry.optional(),
  }));
  return send(await updateDebt(s.user.id, id, {
    expectedVersion: body.expectedVersion, title: body.title, memo: body.memo,
    entry: body.entry ? toEntryInput(body.entry) : undefined,
  }));
});

export const deleteDebtHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  return send(await deleteDebt(s.user.id, await idParam(ctx)));
});

export const addPaymentHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const key = idemKey(req);
  const id = await idParam(ctx);
  const body = await readJson(req, z.object({
    full: z.boolean().default(false),
    amount: yen("返済額").optional(),
    paidOn: date,
    memo,
  }));
  if (!body.full && body.amount === undefined) throw new ApiError("bad_request", "返済額を入力してください");
  return sendAndNotify(await addPayment(s.user.id, id, key, `POST /debts/${id}/payments ${JSON.stringify(body)}`, {
    full: body.full, amount: body.amount, paidOn: body.paidOn, memo: body.memo,
  }), s.user.id, "返済が記録されました");
});

export const voidPaymentHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const key = idemKey(req);
  const id = await idParam(ctx);
  return send(await voidPayment(s.user.id, id, key, `POST /payments/${id}/void`));
});

export const getGasSettingsHandler = api(async (req) => {
  await requireSession(req);
  return json({ settings: await getGasSettings() });
});

export const putGasSettingsHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    distance: tenths("距離", GAS_LIMITS.distanceKm),
    efficiency: tenths("燃費", GAS_LIMITS.kmPerLiter),
    price: tenths("単価", GAS_LIMITS.yenPerLiter),
  }));
  await putGasSettings(s.user.id, { distanceTenths: b.distance, efficiencyTenths: b.efficiency, priceTenths: b.price });
  return json({ ok: true });
});

export const moneyContextHandler = api(async (req) => {
  const s = await requireSession(req);
  const partner = await getPartner(s.user.id);
  return json({ me: { id: s.user.id, nickname: s.user.nickname }, partner });
});
