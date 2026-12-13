import { z } from "zod";
import { ApiError } from "../errors";
import { MONEY_MESSAGE, notifyOthers } from "../push/service";
import { api, json, readJson, requireSession } from "../http";
import { executeOffset, executeReversal, getOffset, listOffsets, previewOffset, previewReversal } from "../money/offsets";

const uuid = z.string().uuid();
type IdCtx = { params: Promise<{ id: string }> };

function idemKey(req: Request): string {
  const k = req.headers.get("idempotency-key") ?? "";
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(k)) throw new ApiError("bad_request", "送信の識別キーがありません。画面を読み込み直してください");
  return k;
}
async function idParam(ctx: IdCtx | undefined): Promise<string> {
  const id = ctx ? (await ctx.params).id : "";
  if (!uuid.safeParse(id).success) throw new ApiError("not_found", "相殺が見つかりません");
  return id;
}
function debtIdParam(req: Request): string | null {
  const v = new URL(req.url).searchParams.get("debtId");
  if (v === null || v === "") return null;
  if (!uuid.safeParse(v).success) throw new ApiError("bad_request", "記録の指定が正しくありません");
  return v;
}

export const offsetListHandler = api(async (req) => {
  await requireSession(req);
  return json({ offsets: await listOffsets() });
});

export const offsetPreviewHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await previewOffset(s.user.id));
});

export const offsetExecuteHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const key = idemKey(req);
  const body = await readJson(req, z.object({ expectedVersion: z.number().int().min(0) }));
  const r = await executeOffset(s.user.id, key, `POST /offsets ${JSON.stringify(body)}`, body.expectedVersion);
  if (r.status === 201 && !r.replayed) await notifyOthers(s.user.id, "money", MONEY_MESSAGE("相殺が実行されました"));
  return json(r.body, r.status);
});

export const offsetDetailHandler = api<IdCtx>(async (req, ctx) => {
  await requireSession(req);
  return json(await getOffset(await idParam(ctx)));
});

export const reversalPreviewHandler = api<IdCtx>(async (req, ctx) => {
  await requireSession(req);
  return json(await previewReversal(await idParam(ctx), debtIdParam(req)));
});

export const reversalExecuteHandler = api<IdCtx>(async (req, ctx) => {
  const s = await requireSession(req, { write: true });
  const key = idemKey(req);
  const id = await idParam(ctx);
  const body = await readJson(req, z.object({
    expectedVersion: z.number().int().min(0),
    debtId: uuid.nullable().default(null),
  }));
  const r = await executeReversal(s.user.id, id, body.debtId, key, `POST /offsets/${id}/reversals ${JSON.stringify(body)}`, body.expectedVersion);
  if (r.status === 201 && !r.replayed) await notifyOthers(s.user.id, "money", MONEY_MESSAGE("相殺が取り消されました"));
  return json(r.body, r.status);
});
