export function migrate(
  connectionString: string,
  options?: { dir?: string; log?: (message: string) => void },
): Promise<{ applied: string[] }>;
export function isLocalDatabase(connectionString: string): boolean;
export const migrationsDir: string;
