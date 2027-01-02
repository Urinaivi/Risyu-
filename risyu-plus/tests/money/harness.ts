/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { migrate } from "../../scripts/migrate.mjs";
import * as auth from "@/server/api/auth";
import * as money from "@/server/api/money";
import * as offsets from "@/server/api/offsets";
import * as cal from "@/server/api/calendar";
import * as wishes from "@/server/api/wishes";
import * as gasRoutes from "@/server/api/gas-routes";
import * as letters from "@/server/api/letters";
import * as push from "@/server/api/push";
import * as points from "@/server/api/points";
import * as home from "@/server/api/home";
import * as gacha from "@/server/api/gacha";
import * as meApi from "@/server/api/me";
import * as backupApi from "@/server/api/backup";
import { closePool } from "@/server/db";
import { createTestDatabase, type TestDatabase } from "../db/helpers";

const ORIGIN = "http://app.test";
export const PW_ADMIN = "x7#Qm2!vLp-admin";
export const PW_MEMBER = "k8#Wn3!xMq-boy";

export type TestUser = { id: string; cookie: string; csrf: string; nickname: string };
export type Harness = {
  db: TestDatabase;
  q: (sql: string, p?: unknown[]) => Promise<Record<string, any>[]>;
  me: TestUser; // 管理者
  partner: TestUser; // 彼氏
  call: (u: TestUser, method: string, path: string, body?: unknown, opts?: { key?: string | null; origin?: string | null; csrf?: string | null; noCookie?: boolean }) => Promise<{ status: number; body: any; raw: Buffer; headers: Headers }>;
  close: () => Promise<void>;
};

function mkReq(method: string, path: string, u: TestUser | null, body: unknown, o: { key?: string | null; origin?: string | null; csrf?: string | null; noCookie?: boolean }): Request {
  const h = new Headers({ host: "app.test", "x-real-ip": "10.0.0.1" });
  if (o.origin !== null) h.set("origin", o.origin ?? ORIGIN);
  if (body !== undefined) h.set("content-type", "application/json");
  if (u && !o.noCookie) h.set("cookie", u.cookie);
  if (u && o.csrf !== null) h.set("x-csrf-token", o.csrf ?? u.csrf);
  if (o.key !== null && method !== "GET") h.set("idempotency-key", o.key ?? randomUUID());
  return new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

export async function bootstrap(): Promise<Harness> {
  const db = await createTestDatabase();
  await migrate(db.url, { log: () => undefined });
  Object.assign(process.env, { DATABASE_URL: db.url, SETUP_KEY: "setup-key-for-tests-1234", APP_SECRET: "test-secret-".padEnd(40, "x"), NODE_ENV: "test" });
  delete process.env.APP_ORIGIN;
  const q = async (sql: string, p?: unknown[]) => (await db.query(sql, p)).rows as Record<string, any>[];

  const jreq = (method: string, path: string, body: unknown, cookie?: string, csrf?: string) => {
    const h = new Headers({ host: "app.test", origin: ORIGIN, "x-real-ip": "10.0.0.9", "content-type": "application/json" });
    if (cookie) h.set("cookie", cookie);
    if (csrf) h.set("x-csrf-token", csrf);
    return new Request(ORIGIN + path, { method, headers: h, body: JSON.stringify(body) });
  };
  const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];

  const s = await auth.setupHandler(jreq("POST", "/api/setup", { setupKey: "setup-key-for-tests-1234", nickname: "りな", password: PW_ADMIN }));
  const sb = (await s.json()) as any;
  const me: TestUser = { id: sb.user.id, cookie: cookieOf(s), csrf: sb.csrfToken, nickname: "りな" };
  const inv = (await (await auth.inviteCreateHandler(jreq("POST", "/api/invites", { password: PW_ADMIN }, me.cookie, me.csrf))).json()) as any;
  const j = await auth.joinHandler(jreq("POST", "/api/join", { inviteCode: inv.code, nickname: "かれ", password: PW_MEMBER }));
  const jb = (await j.json()) as any;
  const partner: TestUser = { id: jb.user.id, cookie: cookieOf(j), csrf: jb.csrfToken, nickname: "かれ" };

  const route = (method: string, path: string): ((r: Request, c?: any) => Promise<Response>) => {
    const m = path.match(/^\/api\/debts\/([^/]+)$/);
    const pay = path.match(/^\/api\/debts\/([^/]+)\/payments$/);
    const vd = path.match(/^\/api\/payments\/([^/]+)\/void$/);
    if (path === "/api/debts") return method === "GET" ? money.listDebtsHandler : money.createDebtHandler;
    if (m) return method === "GET" ? money.getDebtHandler : method === "PATCH" ? money.updateDebtHandler : money.deleteDebtHandler;
    if (pay) return money.addPaymentHandler;
    if (vd) return money.voidPaymentHandler;
    if (path === "/api/offsets") return method === "GET" ? offsets.offsetListHandler : offsets.offsetExecuteHandler;
    if (path === "/api/offsets/preview") return offsets.offsetPreviewHandler;
    if (/^\/api\/offsets\/[^/]+\/reversals\/preview$/.test(path)) return offsets.reversalPreviewHandler;
    if (/^\/api\/offsets\/[^/]+\/reversals$/.test(path)) return offsets.reversalExecuteHandler;
    if (/^\/api\/offsets\/[^/]+$/.test(path)) return offsets.offsetDetailHandler;
    if (path === "/api/gas-routes") return method === "GET" ? gasRoutes.listGasRoutesHandler : gasRoutes.createGasRouteHandler;
    if (/^\/api\/gas-routes\/[^/]+$/.test(path)) return gasRoutes.deleteGasRouteHandler;
    if (path === "/api/wish-images") return wishes.wishImageUploadHandler;
    if (/^\/api\/wish-images\/[^/]+$/.test(path)) return wishes.wishImageGetHandler;
    if (path === "/api/wishes") return method === "GET" ? wishes.wishListHandler : wishes.wishCreateHandler;
    if (/^\/api\/wishes\/[^/]+$/.test(path)) return method === "GET" ? wishes.wishGetHandler : method === "PATCH" ? wishes.wishUpdateHandler : wishes.wishDeleteHandler;
    if (path === "/api/letters") return method === "GET" ? letters.letterListHandler : letters.letterCreateHandler;
    if (path === "/api/letters/counts") return letters.letterCountsHandler;
    if (path === "/api/letters/resolutions/seen") return letters.resolutionsSeenHandler;
    const la = path.match(/^\/api\/letters\/[^/]+\/(read|resolve|unresolve|hide)$/);
    if (la) return { read: letters.letterReadHandler, resolve: letters.letterResolveHandler, unresolve: letters.letterUnresolveHandler, hide: letters.letterHideHandler }[la[1] as "read"];
    if (/^\/api\/letters\/[^/]+$/.test(path)) return method === "PATCH" ? letters.letterEditHandler : letters.letterGetHandler;
    if (path === "/api/points/admin") return points.pointsAdminHandler;
    if (path === "/api/points/admin/catalog") return points.pointsAdminCatalogCreateHandler;
    if (/^\/api\/points\/admin\/catalog\/[^/]+$/.test(path)) return points.pointsAdminCatalogItemHandler;
    if (/^\/api\/points\/admin\/proposals\/[^/]+\/approve$/.test(path)) return points.pointsAdminApproveHandler;
    if (/^\/api\/points\/admin\/proposals\/[^/]+\/reject$/.test(path)) return points.pointsAdminRejectHandler;
    if (path === "/api/points/admin/clears") return method === "GET" ? points.pointsAdminClearsHandler : points.pointsAdminClearSetHandler;
    if (path === "/api/points/catalog") return points.pointsCatalogHandler;
    if (path === "/api/points/tickets") return method === "GET" ? points.pointsTicketsHandler : points.pointsExchangeHandler;
    if (path === "/api/points/proposals") return points.pointsProposalHandler;
    const pt = path.match(/^\/api\/points\/tickets\/[^/]+\/(cancel|request|withdraw)$/);
    if (pt) return { cancel: points.pointsTicketCancelHandler, request: points.pointsTicketRequestHandler, withdraw: points.pointsTicketWithdrawHandler }[pt[1] as "cancel"];
    if (/^\/api\/points\/tickets\/[^/]+$/.test(path)) return points.pointsTicketGetHandler;
    if (/^\/api\/points\/requests\/[^/]+\/approve$/.test(path)) return points.pointsRequestApproveHandler;
    if (/^\/api\/points\/notices\/[^/]+\/read$/.test(path)) return points.pointsNoticeReadHandler;
    if (path === "/api/points/home") return points.pointsHomeHandler;
    if (path === "/api/points/ledger") return points.pointsLedgerHandler;
    if (path === "/api/points/goal") return points.pointsGoalHandler;
    if (path === "/api/points/clear") return points.pointsClearHandler;
    if (path === "/api/points/week-clear") return points.pointsWeekClearHandler;
    if (path === "/api/points/admin/week-bonus") return method === "GET" ? points.pointsWeekBonusGetHandler : points.pointsWeekBonusHandler;
    if (path === "/api/push/config") return push.pushConfigHandler;
    if (path === "/api/push/subscribe") return push.pushSubscribeHandler;
    if (path === "/api/push/unsubscribe") return push.pushUnsubscribeHandler;
    if (path === "/api/push/prefs") return push.pushPrefsHandler;
    if (path === "/api/push/test") return push.pushTestHandler;
    if (path === "/api/me/profile") return method === "GET" ? meApi.profileGetHandler : meApi.profileUpdateHandler;
    if (path === "/api/me/password") return meApi.passwordHandler;
    if (path === "/api/me/settings") return meApi.settingsHandler;
    if (path === "/api/recovery-key/rotate") return auth.recoveryRotateHandler;
    if (/^\/api\/users\/[^/]+\/avatar$/.test(path)) return meApi.avatarHandler(path.split("/")[3]);
    if (path === "/api/backup/export") return backupApi.backupExportHandler;
    if (path === "/api/gacha/admin/overview") return gacha.gachaAdminOverviewHandler;
    if (path === "/api/gacha/admin/themes") return gacha.gachaAdminThemeCreateHandler;
    if (/^\/api\/gacha\/admin\/themes\/[^/]+$/.test(path)) return gacha.gachaAdminThemeHandler(method as "PATCH");
    if (path === "/api/gacha/admin/parts") return gacha.gachaAdminPartCreateHandler;
    if (path === "/api/gacha/strokes") return gacha.gachaStrokesHandler;
    if (path === "/api/gacha/admin/defaults") return gacha.gachaAdminDefaultsHandler;
    if (/^\/api\/gacha\/admin\/expressions\/[a-z]+$/.test(path)) return gacha.gachaAdminExpressionHandler;
    if (/^\/api\/gacha\/admin\/parts\/[^/]+$/.test(path)) return gacha.gachaAdminPartHandler(method as "PATCH");
    if (path === "/api/gacha/admin/rates") return gacha.gachaAdminRatesHandler;
    if (path === "/api/gacha/admin/quests") return gacha.gachaAdminQuestCreateHandler;
    if (/^\/api\/gacha\/admin\/quests\/[^/]+$/.test(path)) return gacha.gachaAdminQuestHandler(method as "PATCH");
    if (path === "/api/gacha/admin/events") return gacha.gachaAdminEventCreateHandler;
    if (/^\/api\/gacha\/admin\/events\/[^/]+$/.test(path)) return gacha.gachaAdminEventHandler(method as "PATCH");
    if (path === "/api/gacha/admin/images") return gacha.gachaAdminImageUploadHandler;
    if (/^\/api\/gacha\/images\/[^/]+$/.test(path)) return gacha.gachaImageGetHandler;
    if (/^\/api\/gacha\/events\/[^/]+\/claim$/.test(path)) return gacha.gachaEventClaimHandler;
    if (path === "/api/gacha/sell") return gacha.gachaSellHandler;
    if (path === "/api/gacha/sales") return gacha.gachaSalesHandler;
    if (path === "/api/gacha/rescue") return gacha.gachaRescueHandler;
    if (path === "/api/gacha/avatars") return gacha.gachaAvatarsHandler;
    if (path === "/api/gacha/dress") return gacha.gachaDressHandler;
    if (path === "/api/gacha/avatar") return gacha.gachaAvatarSaveHandler;
    if (path === "/api/gacha/dress-draft") return method === "PUT" ? gacha.gachaDraftHandler("PUT") : gacha.gachaDraftHandler("DELETE");
    if (path === "/api/gacha/outfits") return gacha.gachaOutfitCreateHandler;
    if (path === "/api/gacha/outfits/reorder") return gacha.gachaOutfitReorderHandler;
    if (/^\/api\/gacha\/outfits\/[^/]+$/.test(path)) return method === "PATCH" ? gacha.gachaOutfitPatchHandler : gacha.gachaOutfitDeleteHandler;
    if (path === "/api/gacha/dex") return gacha.gachaDexHandler;
    if (path === "/api/gacha/albums") return method === "GET" ? gacha.gachaAlbumListHandler : gacha.gachaAlbumCreateHandler;
    if (/^\/api\/gacha\/albums\/[^/]+$/.test(path)) return method === "GET" ? gacha.gachaAlbumGetHandler : gacha.gachaAlbumDeleteHandler;
    if (path === "/api/gacha/exchange") return method === "GET" ? gacha.gachaExchangeListHandler : gacha.gachaExchangeCreateHandler;
    const gx = path.match(/^\/api\/gacha\/exchange\/[^/]+\/(accept|decline|cancel)$/);
    if (gx) return gacha.gachaExchangeActionHandler(gx[1] as "accept");
    if (path === "/api/gacha/home") return gacha.gachaHomeHandler;
    if (path === "/api/gacha/login") return gacha.gachaLoginHandler;
    if (path === "/api/gacha/mahjong") return gacha.gachaMahjongStateHandler;
    if (path === "/api/gacha/mahjong/join") return gacha.gachaMahjongJoinHandler;
    if (path === "/api/gacha/mahjong/act") return gacha.gachaMahjongActHandler;
    if (path === "/api/gacha/admin/mahjong") return method === "GET" ? gacha.gachaMahjongConfigGetHandler : gacha.gachaMahjongConfigPutHandler;
    if (path === "/api/gacha/badges") return gacha.gachaBadgesHandler;
    if (path === "/api/gacha/barista/customer") return gacha.gachaBaristaCustomerHandler;
    if (path === "/api/gacha/barista/customers") return gacha.gachaBaristaCustomerDexHandler;
    if (path === "/api/gacha/admin/barista/customers") return method === "GET" ? gacha.gachaBaristaAdminCustomersGetHandler : gacha.gachaBaristaAdminCustomersPutHandler;
    if (path === "/api/gacha/admin/barista/items") return method === "GET" ? gacha.gachaBaristaAdminItemsGetHandler : gacha.gachaBaristaAdminItemsPutHandler;
    if (path === "/api/gacha/barista") return gacha.gachaBaristaStateHandler;
    if (path === "/api/gacha/barista/start") return gacha.gachaBaristaStartHandler;
    if (path === "/api/gacha/barista/ask") return gacha.gachaBaristaAskHandler;
    if (path === "/api/gacha/barista/finish") return gacha.gachaBaristaFinishHandler;
    if (path === "/api/gacha/admin/barista") return method === "GET" ? gacha.gachaBaristaConfigGetHandler : gacha.gachaBaristaConfigPutHandler;
    if (path === "/api/gacha/minigame") return gacha.gachaMiniStateHandler;
    if (path === "/api/gacha/minigame/start") return gacha.gachaMiniStartHandler;
    if (path === "/api/gacha/minigame/finish") return gacha.gachaMiniFinishHandler;
    if (path === "/api/gacha/admin/minigame") return method === "GET" ? gacha.gachaMiniConfigGetHandler : gacha.gachaMiniConfigPutHandler;
    if (path === "/api/gacha/admin/motion") return method === "GET" ? gacha.gachaMotionGetHandler : gacha.gachaMotionPutHandler;
    if (path === "/api/gacha/draw") return gacha.gachaDrawHandler;
    if (path === "/api/gacha/history") return gacha.gachaHistoryHandler;
    if (path === "/api/gacha/ledger") return gacha.gachaLedgerHandler;
    if (path === "/api/gacha/quests/claim") return gacha.gachaQuestClaimHandler;
    if (path === "/api/gacha/admin/settings") return method === "GET" ? gacha.gachaSettingsGetHandler : gacha.gachaSettingsPutHandler;
    if (path === "/api/gacha/admin/grant") return gacha.gachaAdminGrantHandler;
    if (path === "/api/home") return home.homeHandler;
    if (path === "/api/calendar") return cal.calendarHandler;
    if (path === "/api/cycle") return cal.cycleHandler;
    if (path === "/api/memos") return cal.memoCreateHandler;
    if (/^\/api\/memos\/[^/]+$/.test(path)) return method === "PATCH" ? cal.memoUpdateHandler : cal.memoDeleteHandler;
    if (path === "/api/periods") return cal.periodCreateHandler;
    if (path === "/api/period-days") return cal.periodDayHandler;
    if (/^\/api\/periods\/[^/]+$/.test(path)) return method === "PATCH" ? cal.periodUpdateHandler : cal.periodDeleteHandler;
    if (path === "/api/spotting") return cal.spottingCreateHandler;
    if (/^\/api\/spotting\/[^/]+$/.test(path)) return cal.spottingDeleteHandler;
    if (path === "/api/gas-settings") return method === "GET" ? money.getGasSettingsHandler : money.putGasSettingsHandler;
    throw new Error("unknown route " + path);
  };
  const call: Harness["call"] = async (u, method, path, body, opts = {}) => {
    const id = (path.match(/\/(?:debts|payments|offsets|memos|periods|spotting|wishes|letters|tickets|requests|notices|catalog|proposals|gas-routes|wish-images|outfits|albums|exchange|themes|parts|events|images|quests|expressions)\/([^/?]+)/) ?? [])[1];
    const res = await route(method, path.split("?")[0])(mkReq(method, path, u, body, opts), id ? { params: Promise.resolve({ id, key: id }) } : undefined);
    const raw = Buffer.from(await res.arrayBuffer());
    let parsed: any = null;
    try { parsed = JSON.parse(raw.toString("utf8")); } catch { /* 暗号化ファイルなど、JSONでないもの */ }
    return { status: res.status, body: parsed, raw, headers: res.headers };
  };
  return { db, q, me, partner, call, close: async () => { await closePool(); await db.drop(); } };
}

export const manualEntry = (over: Record<string, unknown> = {}) => ({
  kind: "manual", occurredOn: "2026-12-01", debtorSide: "partner", totalPaid: 3000, amount: 1500, ...over,
});
