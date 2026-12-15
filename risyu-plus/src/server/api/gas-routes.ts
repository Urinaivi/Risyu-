import { z } from "zod";
import { GAS_LIMITS, parseTenths } from "../../lib/money-calc";
import { ApiError } from "../errors";
import { query } from "../db";
import { api, json, readJson, requireSession } from "../http";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 50;

type Row = { id: string; name: string; distance_tenths: number };
const view = (r: Row) => ({ id: r.id, name: r.name, distanceTenths: r.distance_tenths });

export const listGasRoutesHandler = api(async (req) => {
  await requireSession(req);
  const rows = await query<Row>(`select id, name, distance_tenths from public.gas_routes order by created_at, id`);
  return json({ routes: rows.map(view) });
});

export const createGasRouteHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({
    name: z.string({ error: "名前を入力してください" }).transform((v) => v.trim())
      .pipe(z.string().min(1, "名前を入力してください").max(30, "名前は30文字以内にしてください")),
    distance: z.string({ error: "距離を入力してください" }),
  }));
  const d = parseTenths(b.distance, GAS_LIMITS.distanceKm);
  if (d === null) throw new ApiError("bad_request", `距離は0より大きく${GAS_LIMITS.distanceKm.toLocaleString("ja-JP")}以下、小数第1位までで入力してください`);
  const n = await query<{ n: number }>(`select count(*)::int as n from public.gas_routes`);
  if (n[0].n >= MAX) throw new ApiError("conflict", `テンプレは${MAX}件までです。使わないものを消してください`);
  const r = await query<Row>(`insert into public.gas_routes (name, distance_tenths, created_by) values ($1,$2,$3) returning id, name, distance_tenths`, [b.name, d, s.user.id]);
  return json({ route: view(r[0]) }, 201);
});

export const deleteGasRouteHandler = api<Ctx>(async (req, ctx) => {
  await requireSession(req, { write: true });
  const id = (await ctx.params).id;
  if (!UUID.test(id)) throw new ApiError("not_found", "テンプレが見つかりません");
  const r = await query(`delete from public.gas_routes where id = $1 returning id`, [id]);
  if (r.length === 0) throw new ApiError("not_found", "テンプレが見つかりません");
  return json({ ok: true });
});
