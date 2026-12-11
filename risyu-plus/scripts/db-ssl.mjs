// DB接続のSSL設定（アプリ・マイグレーション・各スクリプトで共通）。
// - 手元のDB（localhost など）：SSLなし。
// - それ以外：必ず暗号化し、サーバーの証明書を確認する。
//     DATABASE_CA_CERT       … Supabase の「ルート証明書」の中身（-----BEGIN CERTIFICATE----- から始まる文章）
//     DATABASE_CA_CERT_FILE  … 同じ証明書を保存したファイルの場所（自分のPCで使うとき用）
//   証明書が設定されていなければ、安全のため接続しない。
//   どうしても確認なしで接続する場合だけ DATABASE_SSL_NO_VERIFY=1（暗号化はされるが、相手の確認はしない）。
// - 接続先の名前が証明書と合わないとき用の逃げ道：DATABASE_SSL_SKIP_HOSTNAME_CHECK=1
//   （証明書が正しい発行元のものかどうかは、引き続き確認する）
import { readFileSync } from "node:fs";

const LOCAL_HOSTS = new Set(["", "localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLocalUrl(connectionString) {
  try {
    return LOCAL_HOSTS.has(new URL(connectionString).hostname);
  } catch {
    return false;
  }
}

/** URLに書かれた sslmode などは、こちらの設定と食い違うので取り除く */
export function stripSslParams(connectionString) {
  return connectionString.replace(
    /([?&])(sslmode|sslcert|sslkey|sslrootcert|ssl)=[^&]*(&?)/gi,
    (_m, sep, _k, tail) => (tail ? sep : ""),
  ).replace(/\?$/, "");
}

export function sslOptionsFor(connectionString, env = process.env) {
  if (isLocalUrl(connectionString)) return undefined;
  let ca = (env.DATABASE_CA_CERT ?? "").trim();
  if (!ca && env.DATABASE_CA_CERT_FILE) {
    try {
      ca = readFileSync(env.DATABASE_CA_CERT_FILE, "utf8");
    } catch {
      throw new Error("DATABASE_CA_CERT_FILE に指定されたファイルを読み込めませんでした");
    }
  }
  if (ca) {
    ca = ca.replace(/\\n/g, "\n");
    if (!ca.includes("-----BEGIN CERTIFICATE-----")) {
      throw new Error(
        "DATABASE_CA_CERT は、証明書の文章（-----BEGIN CERTIFICATE----- から始まるもの）をそのまま設定してください",
      );
    }
    const options = { ca, rejectUnauthorized: true };
    if (env.DATABASE_SSL_SKIP_HOSTNAME_CHECK === "1") options.checkServerIdentity = () => undefined;
    return options;
  }
  if (env.DATABASE_SSL_NO_VERIFY === "1") return { rejectUnauthorized: false };
  throw new Error(
    "DBの証明書が設定されていません。DATABASE_CA_CERT（Supabase の SSL 証明書）を設定してください。" +
      "手順は DEPLOY.md を見てください。",
  );
}

/** pg.Client / pg.Pool に渡す設定 */
export function pgConfig(connectionString, env = process.env) {
  return { connectionString: stripSslParams(connectionString), ssl: sslOptionsFor(connectionString, env) };
}
