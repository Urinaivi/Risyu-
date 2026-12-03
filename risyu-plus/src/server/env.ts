// 環境変数の読み取り。値そのものは絶対にログや画面に出さない。
export type Env = {
  databaseUrl: string;
  setupKey: string;
  appSecret: string;
  appOrigin: string | null;
  isProduction: boolean;
};

export function getEnv(): Env {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  const setupKey = process.env.SETUP_KEY ?? "";
  const appSecret = process.env.APP_SECRET ?? "";
  if (!databaseUrl) throw new Error("環境変数 DATABASE_URL が設定されていません");
  if (setupKey.length < 16) throw new Error("環境変数 SETUP_KEY は16文字以上で設定してください");
  if (appSecret.length < 32) throw new Error("環境変数 APP_SECRET は32文字以上で設定してください");
  const origin = (process.env.APP_ORIGIN ?? "").trim().replace(/\/+$/, "");
  return {
    databaseUrl,
    setupKey,
    appSecret,
    appOrigin: origin || null,
    isProduction: process.env.NODE_ENV === "production",
  };
}
