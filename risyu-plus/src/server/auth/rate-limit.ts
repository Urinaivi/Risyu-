import { query, type Tx } from "../db";
import { getEnv } from "../env";
import { ApiError } from "../errors";
import { hmacHex } from "./codes";

export type Bucket = {
  /** 用途ごとの名前（例：login-ip-nick） */
  name: string;
  /** 識別する値（接続元やニックネーム。保存時は鍵付きハッシュにする） */
  key: string;
  max: number;
  windowSeconds: number;
  lockSeconds: number;
};

const MIN = 60;

export const LIMITS = {
  loginIpNick: (ip: string, nick: string): Bucket => ({
    name: "login-ip-nick", key: `${ip}|${nick}`, max: 5, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  loginIp: (ip: string): Bucket => ({
    name: "login-ip", key: ip, max: 20, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  loginNick: (nick: string): Bucket => ({
    name: "login-nick", key: nick, max: 30, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  setupIp: (ip: string): Bucket => ({
    name: "setup-ip", key: ip, max: 5, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  setupGlobal: (): Bucket => ({
    name: "setup-all", key: "all", max: 20, windowSeconds: 60 * MIN, lockSeconds: 60 * MIN,
  }),
  joinIp: (ip: string): Bucket => ({
    name: "join-ip", key: ip, max: 5, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  joinGlobal: (): Bucket => ({
    name: "join-all", key: "all", max: 20, windowSeconds: 60 * MIN, lockSeconds: 60 * MIN,
  }),
  recoverIp: (ip: string): Bucket => ({
    name: "recover-ip", key: ip, max: 5, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
  recoverGlobal: (): Bucket => ({
    name: "recover-all", key: "all", max: 10, windowSeconds: 60 * MIN, lockSeconds: 60 * MIN,
  }),
  sensitiveUser: (userId: string): Bucket => ({
    name: "sensitive-user", key: userId, max: 5, windowSeconds: 15 * MIN, lockSeconds: 15 * MIN,
  }),
};

function bucketHash(b: Bucket): string {
  return hmacHex(getEnv().appSecret, `bucket:${b.name}`, b.key);
}

/** 制限中なら 429 を投げる（制限中の試行は回数に数えない） */
export async function assertNotLocked(buckets: Bucket[]): Promise<void> {
  const hashes = buckets.map(bucketHash);
  const rows = await query<{ wait: number }>(
    `select ceil(extract(epoch from (max(locked_until) - now())))::int as wait
       from public.login_attempts
      where bucket_hash = any($1::text[]) and locked_until > now()`,
    [hashes],
  );
  const wait = rows[0]?.wait;
  if (wait && wait > 0) {
    const minutes = Math.ceil(wait / 60);
    throw new ApiError(
      "too_many_requests",
      `試行回数が多すぎます。${minutes}分ほど待ってからやり直してください`,
      wait,
    );
  }
}

const FAIL_SQL = `
insert into public.login_attempts (bucket_hash, failed_count, window_started_at, locked_until)
values ($1, 1, now(), case when 1 >= $2::int then now() + make_interval(secs => $4::double precision) end)
on conflict (bucket_hash) do update set
  failed_count = case when public.login_attempts.window_started_at < now() - make_interval(secs => $3::double precision)
                      then 1 else public.login_attempts.failed_count + 1 end,
  window_started_at = case when public.login_attempts.window_started_at < now() - make_interval(secs => $3::double precision)
                           then now() else public.login_attempts.window_started_at end,
  locked_until = case when (case when public.login_attempts.window_started_at < now() - make_interval(secs => $3::double precision)
                                 then 1 else public.login_attempts.failed_count + 1 end) >= $2::int
                      then now() + make_interval(secs => $4::double precision)
                      else public.login_attempts.locked_until end,
  updated_at = now()`;

export async function recordFailure(buckets: Bucket[]): Promise<void> {
  for (const b of buckets) {
    await query(FAIL_SQL, [bucketHash(b), b.max, b.windowSeconds, b.lockSeconds]);
  }
}

export async function clearFailures(buckets: Bucket[], tx?: Tx): Promise<void> {
  const run = tx ? tx.query : query;
  await run(`delete from public.login_attempts where bucket_hash = any($1::text[])`, [buckets.map(bucketHash)]);
}

/** 古い記録の掃除（ログインのたびに少しだけ実行する） */
export async function pruneAttempts(): Promise<void> {
  await query(
    `delete from public.login_attempts
      where updated_at < now() - interval '2 days' and (locked_until is null or locked_until < now())`,
  );
}
