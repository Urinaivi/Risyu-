import { z } from "zod";
import { getHome, getLedger, setGoal, setTodayClear } from "../points/service";
import { api, json, readJson, requireSession } from "../http";

const limit = (label: string) =>
  z.preprocess((v) => (v === "" ? null : v),
    z.number({ error: `${label}は数字で入力してください` }).int(`${label}は整数（円）で入力してください`)
      .min(1, `${label}は1円以上にしてください`).max(100_000_000, `${label}が大きすぎます`).nullable()).default(null);

export const pointsHomeHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getHome(s.user));
});
export const pointsLedgerHandler = api(async (req) => {
  const s = await requireSession(req);
  return json(await getLedger(s.user));
});
export const pointsGoalHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ dailyLimit: limit("1日の上限"), weeklyLimit: limit("1週間の上限") }));
  await setGoal(s.user, b);
  return json(await getHome(s.user), 201);
});
export const pointsClearHandler = api(async (req) => {
  const s = await requireSession(req, { write: true });
  const b = await readJson(req, z.object({ cleared: z.boolean({ error: "クリアか取り消しかを指定してください" }) }));
  await setTodayClear(s.user, b.cleared);
  return json(await getHome(s.user));
});
