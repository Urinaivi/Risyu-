export function isLocalUrl(connectionString: string): boolean;
export function stripSslParams(connectionString: string): string;
export function sslOptionsFor(
  connectionString: string,
  env?: Record<string, string | undefined>,
): { ca?: string; rejectUnauthorized: boolean; checkServerIdentity?: () => undefined } | undefined;
export function pgConfig(
  connectionString: string,
  env?: Record<string, string | undefined>,
): { connectionString: string; ssl: ReturnType<typeof sslOptionsFor> };
