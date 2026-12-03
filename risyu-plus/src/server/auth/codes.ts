import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

// 読み間違えにくい文字だけを使う（I, L, O, U を除く Crockford 方式）
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomCode(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

function group(code: string, size: number): string {
  return code.match(new RegExp(`.{1,${size}}`, "g"))!.join("-");
}

/** 入力されたコードを正規化（小文字・ハイフン・空白・紛らわしい文字を吸収） */
export function normalizeCode(input: string): string {
  return input
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[\s\-_]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

/** 復旧キー：20文字（100ビット）。4文字ごとにハイフン区切り */
export function generateRecoveryKey(): string {
  return group(randomCode(20), 4);
}

/** 招待コード：10文字。有効1時間・1回限り */
export function generateInviteCode(): string {
  return group(randomCode(10), 5);
}

export function isPlausibleRecoveryKey(normalized: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(normalized);
}
export function isPlausibleInviteCode(normalized: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(normalized);
}

export function hmacHex(secret: string, purpose: string, value: string): string {
  return createHmac("sha256", secret).update(`${purpose}:${value}`).digest("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** 長さに関係なく一定時間で比較する */
export function safeEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a).digest();
  const db = createHash("sha256").update(b).digest();
  return timingSafeEqual(da, db);
}
