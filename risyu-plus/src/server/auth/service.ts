import { isUniqueViolation, query, withTx } from "../db";
import { getEnv } from "../env";
import { ApiError } from "../errors";
import {
  generateInviteCode,
  generateRecoveryKey,
  hmacHex,
  isPlausibleInviteCode,
  isPlausibleRecoveryKey,
  normalizeCode,
  safeEqual,
} from "./codes";
import { checkPasswordPolicy, dummyVerify, hashSecret, verifySecret } from "./password";
import {
  assertNotLocked,
  clearFailures,
  LIMITS,
  pruneAttempts,
  recordFailure,
  type Bucket,
} from "./rate-limit";
import { createSession, purgeExpiredSessions, type AuthUser } from "./session";

export const INVITE_HOURS = 1;

export function nicknameKey(nickname: string): string {
  return nickname.normalize("NFKC").trim().toLowerCase();
}

export type Status = { setupDone: boolean; memberExists: boolean };

export async function getStatus(): Promise<Status> {
  const rows = await query<{ setup_done: boolean; member_exists: boolean }>(
    `select exists (select 1 from public.setup_status) as setup_done,
            exists (select 1 from public.users where role = 'member') as member_exists`,
  );
  return { setupDone: rows[0].setup_done, memberExists: rows[0].member_exists };
}

type Authed = { user: AuthUser; sessionToken: string };

// ---------- 初回セットアップ（管理者） ----------
export async function setupAdmin(
  input: { setupKey: string; nickname: string; password: string },
  ip: string,
): Promise<Authed & { recoveryKey: string }> {
  const buckets = [LIMITS.setupIp(ip), LIMITS.setupGlobal()];
  await assertNotLocked(buckets);

  if (!safeEqual(input.setupKey, getEnv().setupKey)) {
    await recordFailure(buckets);
    throw new ApiError("forbidden", "セットアップキーが正しくありません");
  }
  if ((await getStatus()).setupDone) {
    throw new ApiError("conflict", "初回セットアップはすでに完了しています");
  }
  const policy = checkPasswordPolicy(input.password, input.nickname);
  if (policy) throw new ApiError("bad_request", policy);

  const passwordHash = await hashSecret(input.password);
  const recoveryKey = generateRecoveryKey();
  const keyHash = await hashSecret(normalizeCode(recoveryKey));

  try {
    return await withTx(async (tx) => {
      // 主キー制約で、同時に2回実行しても1回しか成功しない
      await tx.query(`insert into public.setup_status default values`);
      const [user] = await tx.query<{ id: string }>(
        `insert into public.users (nickname, nickname_key, role, password_hash)
         values ($1, $2, 'admin', $3) returning id`,
        [input.nickname, nicknameKey(input.nickname), passwordHash],
      );
      await tx.query(`insert into public.recovery_credentials (user_id, key_hash) values ($1, $2)`, [
        user.id,
        keyHash,
      ]);
      const sessionToken = await createSession(tx, user.id);
      return {
        user: { id: user.id, nickname: input.nickname, role: "admin" as const },
        sessionToken,
        recoveryKey,
      };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("conflict", "初回セットアップはすでに完了しています");
    throw err;
  }
}

// ---------- 招待コードで参加（彼氏） ----------
export async function joinWithInvite(
  input: { inviteCode: string; nickname: string; password: string },
  ip: string,
): Promise<Authed> {
  const buckets = [LIMITS.joinIp(ip), LIMITS.joinGlobal()];
  await assertNotLocked(buckets);

  const policy = checkPasswordPolicy(input.password, input.nickname);
  if (policy) throw new ApiError("bad_request", policy);

  const code = normalizeCode(input.inviteCode);
  if (!isPlausibleInviteCode(code)) {
    await recordFailure(buckets);
    throw new ApiError("bad_request", "招待コードが正しくないか、期限が切れています");
  }
  const codeHash = hmacHex(getEnv().appSecret, "invite", code);
  const passwordHash = await hashSecret(input.password);

  try {
    return await withTx(async (tx) => {
      const invites = await tx.query<{ id: string }>(
        `select id from public.invites
          where code_hash = $1 and used_at is null and revoked_at is null and expires_at > now()
          for update`,
        [codeHash],
      );
      if (!invites[0]) return null;
      const [user] = await tx.query<{ id: string }>(
        `insert into public.users (nickname, nickname_key, role, password_hash)
         values ($1, $2, 'member', $3) returning id`,
        [input.nickname, nicknameKey(input.nickname), passwordHash],
      );
      await tx.query(`update public.invites set used_at = now(), used_by = $2 where id = $1`, [
        invites[0].id,
        user.id,
      ]);
      const sessionToken = await createSession(tx, user.id);
      return { user: { id: user.id, nickname: input.nickname, role: "member" as const }, sessionToken };
    }).then(async (result) => {
      if (!result) {
        await recordFailure(buckets);
        throw new ApiError("bad_request", "招待コードが正しくないか、期限が切れています");
      }
      return result;
    });
  } catch (err) {
    if (isUniqueViolation(err, "users_nickname_key_unique"))
      throw new ApiError("conflict", "そのニックネームは使えません。別のニックネームにしてください");
    if (isUniqueViolation(err, "users_role_unique"))
      throw new ApiError("conflict", "すでに2人が登録されています");
    throw err;
  }
}

// ---------- ログイン ----------
export async function login(
  input: { nickname: string; password: string },
  ip: string,
): Promise<Authed> {
  const key = nicknameKey(input.nickname);
  const buckets: Bucket[] = [LIMITS.loginIpNick(ip, key), LIMITS.loginIp(ip), LIMITS.loginNick(key)];
  await assertNotLocked(buckets);

  const rows = await query<{ id: string; nickname: string; role: "admin" | "member"; password_hash: string }>(
    `select id, nickname, role, password_hash from public.users where nickname_key = $1`,
    [key],
  );
  const row = rows[0];
  let ok = false;
  if (row) ok = await verifySecret(input.password, row.password_hash);
  else await dummyVerify(input.password);

  if (!ok || !row) {
    await recordFailure(buckets);
    throw new ApiError("unauthorized", "ニックネームかパスワードが正しくありません");
  }
  const sessionToken = await withTx(async (tx) => {
    await clearFailures([buckets[0]], tx);
    return createSession(tx, row.id);
  });
  // 掃除は失敗してもログイン自体には影響させない
  void Promise.all([pruneAttempts(), purgeExpiredSessions()]).catch(() => undefined);
  return { user: { id: row.id, nickname: row.nickname, role: row.role }, sessionToken };
}

// ---------- 復旧キーでパスワード再設定 ----------
export async function recoverWithKey(
  input: { recoveryKey: string; nickname: string; newPassword: string },
  ip: string,
): Promise<{ newRecoveryKey: string }> {
  const buckets = [LIMITS.recoverIp(ip), LIMITS.recoverGlobal()];
  await assertNotLocked(buckets);

  const policy = checkPasswordPolicy(input.newPassword, input.nickname);
  if (policy) throw new ApiError("bad_request", policy);

  const key = normalizeCode(input.recoveryKey);
  const badKey = new ApiError("forbidden", "復旧キーが正しくありません");
  if (!isPlausibleRecoveryKey(key)) {
    await recordFailure(buckets);
    throw badKey;
  }
  const newPasswordHash = await hashSecret(input.newPassword);
  const newRecoveryKey = generateRecoveryKey();
  const newKeyHash = await hashSecret(normalizeCode(newRecoveryKey));

  const outcome = await withTx(async (tx) => {
    // 行ロックで、同じキーを同時に使っても1回しか成功しない
    const creds = await tx.query<{ key_hash: string }>(
      `select key_hash from public.recovery_credentials for update`,
    );
    if (!creds[0] || !(await verifySecret(key, creds[0].key_hash))) return "bad-key" as const;
    const updated = await tx.query(
      `update public.users set password_hash = $2 where nickname_key = $1 returning id`,
      [nicknameKey(input.nickname), newPasswordHash],
    );
    if (!updated[0]) return "no-user" as const;
    await tx.query(`update public.recovery_credentials set key_hash = $1`, [newKeyHash]);
    await tx.query(`delete from public.sessions`); // 全員のログインを無効化
    await tx.query(`delete from public.login_attempts`); // 制限もリセット
    return "ok" as const;
  });

  if (outcome === "bad-key") {
    await recordFailure(buckets);
    throw badKey;
  }
  if (outcome === "no-user") {
    throw new ApiError("bad_request", "そのニックネームのアカウントが見つかりません");
  }
  return { newRecoveryKey };
}

// ---------- 管理者の操作（現在のパスワードの再入力が必要） ----------
export async function assertCurrentPassword(user: AuthUser, password: string): Promise<void> {
  const buckets = [LIMITS.sensitiveUser(user.id)];
  await assertNotLocked(buckets);
  const rows = await query<{ password_hash: string }>(`select password_hash from public.users where id = $1`, [
    user.id,
  ]);
  if (!rows[0] || !(await verifySecret(password, rows[0].password_hash))) {
    await recordFailure(buckets);
    throw new ApiError("forbidden", "パスワードが正しくありません");
  }
  await clearFailures(buckets);
}

export type InviteInfo = { active: { expiresAt: string } | null; memberExists: boolean };

export async function getInviteInfo(): Promise<InviteInfo> {
  const rows = await query<{ expires_at: Date | null; member_exists: boolean }>(
    `select (select expires_at from public.invites
              where used_at is null and revoked_at is null and expires_at > now()) as expires_at,
            exists (select 1 from public.users where role = 'member') as member_exists`,
  );
  return {
    active: rows[0].expires_at ? { expiresAt: rows[0].expires_at.toISOString() } : null,
    memberExists: rows[0].member_exists,
  };
}

export async function createInvite(admin: AuthUser, password: string): Promise<{ code: string; expiresAt: string }> {
  if (admin.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  await assertCurrentPassword(admin, password);
  const code = generateInviteCode();
  const codeHash = hmacHex(getEnv().appSecret, "invite", normalizeCode(code));
  try {
    return await withTx(async (tx) => {
      const member = await tx.query(`select 1 from public.users where role = 'member'`);
      if (member[0]) throw new ApiError("conflict", "すでに2人が登録されているため、招待は発行できません");
      await tx.query(
        `update public.invites set revoked_at = now() where used_at is null and revoked_at is null`,
      );
      const [row] = await tx.query<{ expires_at: Date }>(
        `insert into public.invites (code_hash, created_by, expires_at)
         values ($1, $2, now() + make_interval(hours => $3::int)) returning expires_at`,
        [codeHash, admin.id, INVITE_HOURS],
      );
      return { code, expiresAt: row.expires_at.toISOString() };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("conflict", "同時に操作されました。もう一度お試しください");
    throw err;
  }
}

export async function revokeInvite(admin: AuthUser): Promise<void> {
  if (admin.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  await query(`update public.invites set revoked_at = now() where used_at is null and revoked_at is null`);
}

export async function rotateRecoveryKey(admin: AuthUser, password: string): Promise<{ recoveryKey: string }> {
  if (admin.role !== "admin") throw new ApiError("forbidden", "この操作は管理者だけができます");
  await assertCurrentPassword(admin, password);
  const recoveryKey = generateRecoveryKey();
  const keyHash = await hashSecret(normalizeCode(recoveryKey));
  // 復旧キーが1件もない状態（バックアップから復元した直後など）でも、新しく作れるようにする
  await query(
    `insert into public.recovery_credentials (user_id, key_hash) values ($1, $2)
       on conflict (id) do update set user_id = excluded.user_id, key_hash = excluded.key_hash`,
    [admin.id, keyHash],
  );
  return { recoveryKey };
}
