import { existsSync } from 'node:fs';
import path from 'node:path';

const envPath = path.resolve(import.meta.dirname, '../../.env');

// .env is optional: production supplies variables through the hosting environment.
// A missing DATABASE_URL still fails loudly where it is used (createDb).
export function loadDotEnv(): void {
  if (!existsSync(envPath)) {
    return;
  }

  process.loadEnvFile(envPath);
  const url = process.env.DATABASE_URL;
  // Node's parser silently skips malformed lines (a missing "=" or an unclosed
  // quote), so a broken .env looks like "the variable is gone" or carries a
  // garbage value — surface the real cause early
  if (url && !url.startsWith('postgres://') && !url.startsWith('postgresql://')) {
    throw new Error(`DATABASE_URL in ${envPath} does not look like a postgres URL`);
  }
}
