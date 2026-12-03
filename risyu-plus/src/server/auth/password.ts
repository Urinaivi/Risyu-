import { argon2id, argon2Verify } from "hash-wasm";
import { randomBytes } from "node:crypto";

// Argon2id（OWASP の最低推奨：メモリ19 MiB / 反復2 / 並列1 以上）
const PARAMS = { memorySize: 19456, iterations: 3, parallelism: 1, hashLength: 32 } as const;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export async function hashSecret(secret: string): Promise<string> {
  return argon2id({
    password: secret,
    salt: randomBytes(16),
    ...PARAMS,
    outputType: "encoded",
  });
}

export async function verifySecret(secret: string, encoded: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: secret, hash: encoded });
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;
/** 存在しないアカウントでも同じ時間がかかるようにするための見せかけの照合 */
export async function dummyVerify(secret: string): Promise<void> {
  dummyHash ??= hashSecret("dummy-password-for-timing");
  await verifySecret(secret, await dummyHash);
}

const COMMON = new Set(
  [
    "password12",
    "password123",
    "1234567890",
    "12345678910",
    "0123456789",
    "qwertyuiop",
    "qwerty12345",
    "abcdefghij",
    "aaaaaaaaaa",
    "1111111111",
    "0000000000",
    "iloveyou12",
    "passw0rd12",
    "pa55word12",
    "asdfghjkl1",
    "risyu12345",
    "risyuplus1",
  ].map((s) => s.toLowerCase()),
);

/** 問題があれば日本語のメッセージを返す。なければ null */
export function checkPasswordPolicy(password: string, nickname?: string): string | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN) return `パスワードは${PASSWORD_MIN}文字以上にしてください`;
  if (length > PASSWORD_MAX) return `パスワードは${PASSWORD_MAX}文字以内にしてください`;
  const lower = password.normalize("NFKC").toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return "よくあるパスワードは使えません。別のものにしてください";
  if (nickname && lower === nickname.normalize("NFKC").toLowerCase())
    return "ニックネームと同じパスワードは使えません";
  return null;
}
