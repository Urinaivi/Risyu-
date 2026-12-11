import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

// バックアップファイルの暗号化。
//   鍵の作り方：パスフレーズ → scrypt（メモリを多く使う方式。総当たりを遅くする）→ 32バイトの鍵
//   暗号：AES-256-GCM（改ざんも検知できる）。ヘッダー部分も認証の対象にする。
// ファイルは、中身が暗号文だけのJSON。パスフレーズは、どこにも保存しない。
export const BACKUP_FORMAT = "risyu-backup" as const;
export const BACKUP_FILE_VERSION = 1;
export const PASSPHRASE_MIN = 12;
export const PASSPHRASE_MAX = 200;

const SCRYPT = { N: 65536, r: 8, p: 1 } as const;
const MAX_PLAIN_BYTES = 64 * 1024 * 1024; // 展開後の上限（細工されたファイルで巨大になるのを防ぐ）

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

type Envelope = {
  format: typeof BACKUP_FORMAT;
  version: number;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: "aes-256-gcm";
  iv: string;
  tag: string;
  data: string;
};

function deriveKey(passphrase: string, salt: Buffer, p: { N: number; r: number; p: number }): Promise<Buffer> {
  // 全角・半角などの違いで同じ文字列が別物にならないよう、正規化してから使う
  const secret = Buffer.from(passphrase.normalize("NFKC"), "utf8");
  return new Promise((resolve, reject) =>
    scrypt(secret, salt, 32, { N: p.N, r: p.r, p: p.p, maxmem: 256 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

function aadOf(e: Pick<Envelope, "format" | "version" | "kdf" | "cipher" | "iv">): Buffer {
  return Buffer.from(JSON.stringify({ format: e.format, version: e.version, kdf: e.kdf, cipher: e.cipher, iv: e.iv }), "utf8");
}

export function checkPassphrase(passphrase: string): string | null {
  const length = [...passphrase].length;
  if (length < PASSPHRASE_MIN) return `バックアップ用のパスフレーズは${PASSPHRASE_MIN}文字以上にしてください`;
  if (length > PASSPHRASE_MAX) return `バックアップ用のパスフレーズは${PASSPHRASE_MAX}文字以内にしてください`;
  if (/^(.)\1+$/.test(passphrase)) return "同じ文字の繰り返しは使えません";
  return null;
}

export async function encryptBackup(plain: unknown, passphrase: string): Promise<Buffer> {
  const problem = checkPassphrase(passphrase);
  if (problem) throw new BackupError(problem);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, SCRYPT);
  const head = {
    format: BACKUP_FORMAT as typeof BACKUP_FORMAT,
    version: BACKUP_FILE_VERSION as number,
    kdf: { name: "scrypt" as const, ...SCRYPT, salt: salt.toString("base64") },
    cipher: "aes-256-gcm" as const,
    iv: iv.toString("base64"),
  };
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aadOf(head));
  const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(plain), "utf8"))), cipher.final()]);
  const envelope: Envelope = { ...head, tag: cipher.getAuthTag().toString("base64"), data: body.toString("base64") };
  return Buffer.from(JSON.stringify(envelope), "utf8");
}

function parseEnvelope(file: Buffer): Envelope {
  let e: Envelope;
  try {
    e = JSON.parse(file.toString("utf8")) as Envelope;
  } catch {
    throw new BackupError("バックアップファイルの形式が正しくありません");
  }
  const ok =
    e && e.format === BACKUP_FORMAT && e.version === BACKUP_FILE_VERSION && e.cipher === "aes-256-gcm" &&
    e.kdf?.name === "scrypt" && typeof e.kdf.salt === "string" && typeof e.iv === "string" &&
    typeof e.tag === "string" && typeof e.data === "string";
  if (!ok) throw new BackupError("バックアップファイルの形式が正しくありません（対応していない版かもしれません）");
  // 鍵の作り方の設定は、想定した範囲のものだけ受け付ける（細工されたファイルで大量のメモリを使わせない）
  if (e.kdf.N !== SCRYPT.N || e.kdf.r !== SCRYPT.r || e.kdf.p !== SCRYPT.p)
    throw new BackupError("バックアップファイルの形式が正しくありません");
  return e;
}

export async function decryptBackup(file: Buffer, passphrase: string): Promise<unknown> {
  const e = parseEnvelope(file);
  const key = await deriveKey(passphrase, Buffer.from(e.kdf.salt, "base64"), e.kdf);
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(e.iv, "base64"));
    d.setAAD(aadOf(e));
    d.setAuthTag(Buffer.from(e.tag, "base64"));
    const zipped = Buffer.concat([d.update(Buffer.from(e.data, "base64")), d.final()]);
    return JSON.parse(gunzipSync(zipped, { maxOutputLength: MAX_PLAIN_BYTES }).toString("utf8"));
  } catch {
    // 間違い・改ざん・破損は区別せず、同じメッセージにする
    throw new BackupError("パスフレーズが違うか、ファイルが壊れています");
  }
}
