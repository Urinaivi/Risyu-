import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import * as webpushNs from "web-push";

// CommonJSのパッケージなので、読み込み方（ビルド環境）によって default の有無が変わる。どちらでも動くようにする
const webpush: typeof webpushNs = (webpushNs as unknown as { default?: typeof webpushNs }).default ?? webpushNs;
import { query, withTx } from "../db";
import { ApiError } from "../errors";
import { getEnv } from "../env";
import type { AuthUser } from "../auth/session";

// プッシュ通知（iPhoneのホーム画面アプリへの通知）。
// ・通知の文面には、金額やお便りの中身は入れない（ロック画面で他人に見えても困らないように）
// ・通知は「おまけ」。送れなくても、元の操作（お便りを送る・お金を記録する）は失敗させない
// ・届け先は、決まった配信サービス（Apple / Google / Mozilla / Microsoft）だけに限る

export type Category = "letters" | "money" | "login" | "points" | "update";
/** 「update」（新しいバージョンのお知らせ）は設定に関係なく届く */
const COLUMN: Record<Category, string> = { letters: "notify_letters", money: "notify_money", login: "notify_login", points: "notify_points", update: "true" };
export type PushMessage = { title: string; body: string; url: string; tag?: string };
export type Sub = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateKey: string };
/** 戻り値：届け先がもう無効（404/410）なら "gone"、成功なら "ok"、ほかの失敗は "error" */
export type Sender = (sub: Sub, message: PushMessage, vapid: Vapid) => Promise<"ok" | "gone" | "error">;

const ALLOWED_HOSTS = [
  /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
];
/** 登録された届け先が、本物の配信サービスのURLか（アプリのサーバーを、勝手な宛先に通信させないため） */
export function isAllowedPushEndpoint(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password) return false;
  return ALLOWED_HOSTS.some((re) => re.test(u.hostname));
}

// ---------- 鍵（VAPID） ----------
function secretKey(): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(getEnv().appSecret), Buffer.alloc(0), "risyu-push-vapid-v1", 32));
}
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secretKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
export function decryptSecret(token: string): string {
  const [iv, tag, enc] = token.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", secretKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

let cachedKey: { sig: string; vapid: Vapid } | null = null;
export function resetVapidCache(): void { cachedKey = null; }

/** 鍵がまだ無ければ作る。APP_SECRET を変えて読めなくなったときは、作り直して、古い届け先は消す（端末側で再登録が必要） */
export async function getVapid(): Promise<Vapid> {
  const read = () => query<{ public_key: string; private_key_enc: string }>(`select public_key, private_key_enc from public.push_config`);
  let rows = await read();
  if (rows[0]) {
    const sig = createHash("sha256").update(rows[0].private_key_enc).digest("hex");
    if (cachedKey?.sig === sig) return cachedKey.vapid;
    try {
      const vapid = { publicKey: rows[0].public_key, privateKey: decryptSecret(rows[0].private_key_enc) };
      cachedKey = { sig, vapid };
      return vapid;
    } catch {
      await withTx(async (tx) => {
        await tx.query(`delete from public.push_subscriptions`);
        await tx.query(`delete from public.push_config`);
      });
      cachedKey = null;
      rows = [];
    }
  }
  const k = webpush.generateVAPIDKeys();
  await query(
    `insert into public.push_config (public_key, private_key_enc) values ($1, $2) on conflict (id) do nothing`,
    [k.publicKey, encryptSecret(k.privateKey)],
  );
  rows = await read(); // 同時に作られた場合は、先に入った方を使う
  const vapid = { publicKey: rows[0].public_key, privateKey: decryptSecret(rows[0].private_key_enc) };
  cachedKey = { sig: createHash("sha256").update(rows[0].private_key_enc).digest("hex"), vapid };
  return vapid;
}

// ---------- 送信 ----------
const defaultSender: Sender = async (sub, message, vapid) => {
  const origin = getEnv().appOrigin;
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(message),
      {
        vapidDetails: { subject: origin ?? "mailto:risyu-plus@example.com", publicKey: vapid.publicKey, privateKey: vapid.privateKey },
        TTL: 60 * 60 * 24, timeout: 4000, urgency: "normal",
      },
    );
    return "ok";
  } catch (err) {
    const code = (err as { statusCode?: number }).statusCode;
    return code === 404 || code === 410 ? "gone" : "error";
  }
};
let sender: Sender = defaultSender;
/** テスト用：本物の配信サービスに送らず、送った内容を記録するための差し替え */
export function setPushSender(s: Sender | null): void { sender = s ?? defaultSender; }

async function deliver(subs: { id: string; endpoint: string; p256dh: string; auth: string }[], message: PushMessage): Promise<number> {
  if (subs.length === 0) return 0;
  const vapid = await getVapid();
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(subs.map(async (s) => {
    if (!isAllowedPushEndpoint(s.endpoint)) { gone.push(s.id); return; }
    const r = await sender(s, message, vapid);
    if (r === "ok") sent++; else if (r === "gone") gone.push(s.id);
  }));
  if (gone.length) await query(`delete from public.push_subscriptions where id = any($1::uuid[])`, [gone]);
  return sent;
}

/** 指定した人たちに、その種類の通知をオンにしている場合だけ送る。何があっても例外は投げない */
export async function notifyUsers(userIds: string[], category: Category, message: PushMessage): Promise<void> {
  try {
    if (userIds.length === 0) return;
    const col = COLUMN[category];
    const subs = await query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
      `select p.id, p.endpoint, p.p256dh, p.auth
         from public.push_subscriptions p
         left join public.user_settings s on s.user_id = p.user_id
        where p.user_id = any($1::uuid[]) and ${category === "update" ? "true" : `coalesce(s.${col}, true)`}`,
      [userIds],
    );
    await deliver(subs, message);
  } catch {
    // 通知の失敗は、元の操作には影響させない
  }
}

export async function notifyOthers(actorId: string, category: Category, message: PushMessage): Promise<void> {
  try {
    const rows = await query<{ id: string }>(`select id from public.users where id <> $1`, [actorId]);
    await notifyUsers(rows.map((r) => r.id), category, message);
  } catch { /* 同上 */ }
}
export async function notifyAdmins(exceptId: string, category: Category, message: PushMessage): Promise<void> {
  try {
    const rows = await query<{ id: string }>(`select id from public.users where role = 'admin' and id <> $1`, [exceptId]);
    await notifyUsers(rows.map((r) => r.id), category, message);
  } catch { /* 同上 */ }
}

export const MONEY_MESSAGE = (what: string): PushMessage => ({ title: "Risyu+", body: what, url: "/money", tag: "money" });

/** ログインの通知は、同じ人につき1時間に1回まで */
export async function notifyLogin(user: { id: string; nickname: string }): Promise<void> {
  try {
    const rows = await query(
      `insert into public.user_settings (user_id, login_notified_at) values ($1, now())
       on conflict (user_id) do update set login_notified_at = now()
         where public.user_settings.login_notified_at is null
            or public.user_settings.login_notified_at < now() - interval '1 hour'
       returning user_id`,
      [user.id],
    );
    if (rows.length === 0) return;
    await notifyOthers(user.id, "login", { title: "Risyu+", body: `${user.nickname}さんがログインしました`, url: "/home", tag: "login" });
  } catch { /* 同上 */ }
}

// ---------- 登録・設定 ----------
export type Prefs = { letters: boolean; money: boolean; login: boolean; points: boolean };

export async function getPushState(user: AuthUser): Promise<{ publicKey: string; prefs: Prefs; devices: number }> {
  const vapid = await getVapid(); // 鍵の作り直しで登録が消えることがあるので、先に済ませる
  const rows = await
    query<{ letters: boolean; money: boolean; login: boolean; points: boolean; devices: number }>(
      `select coalesce(s.notify_letters, true) as letters, coalesce(s.notify_money, true) as money,
              coalesce(s.notify_login, true) as login, coalesce(s.notify_points, true) as points,
              (select count(*)::int from public.push_subscriptions p where p.user_id = $1) as devices
         from (select 1) x left join public.user_settings s on s.user_id = $1`,
      [user.id],
    );
  const r = rows[0];
  return { publicKey: vapid.publicKey, prefs: { letters: r.letters, money: r.money, login: r.login, points: r.points }, devices: r.devices };
}

const MAX_DEVICES = 10;
export async function subscribe(user: AuthUser, sub: Sub): Promise<void> {
  if (!isAllowedPushEndpoint(sub.endpoint)) throw new ApiError("bad_request", "この端末の通知先は使えません");
  await withTx(async (tx) => {
    await tx.query(
      `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,$2,$3,$4)
       on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      [user.id, sub.endpoint, sub.p256dh, sub.auth],
    );
    await tx.query(
      `delete from public.push_subscriptions where user_id = $1 and id not in
         (select id from public.push_subscriptions where user_id = $1 order by created_at desc limit ${MAX_DEVICES})`,
      [user.id],
    );
  });
}

export async function unsubscribe(user: AuthUser, endpoint: string): Promise<void> {
  await query(`delete from public.push_subscriptions where user_id = $1 and endpoint = $2`, [user.id, endpoint]);
}

export async function setPrefs(user: AuthUser, p: Partial<Prefs>): Promise<Prefs> {
  const cur = (await getPushState(user)).prefs;
  const n = { letters: p.letters ?? cur.letters, money: p.money ?? cur.money, login: p.login ?? cur.login, points: p.points ?? cur.points };
  await query(
    `insert into public.user_settings (user_id, notify_letters, notify_money, notify_login, notify_points) values ($1,$2,$3,$4,$5)
     on conflict (user_id) do update set notify_letters = excluded.notify_letters,
       notify_money = excluded.notify_money, notify_login = excluded.notify_login, notify_points = excluded.notify_points`,
    [user.id, n.letters, n.money, n.login, n.points],
  );
  return n;
}

/** 自分の端末に、テスト通知を送る（種類ごとのオン・オフには関係なく送る） */
export async function sendTest(user: AuthUser): Promise<number> {
  const subs = await query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    `select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1`, [user.id],
  );
  if (subs.length === 0) throw new ApiError("conflict", "この端末はまだ通知が登録されていません");
  const sent = await deliver(subs, { title: "Risyu+", body: "テスト通知です。届いています🎀", url: "/mypage", tag: "test" });
  if (sent === 0) throw new ApiError("conflict", "通知を送れませんでした。いったん通知をオフにして、もう一度オンにしてみてください");
  return sent;
}
