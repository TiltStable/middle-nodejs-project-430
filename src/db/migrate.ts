import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { loadDotEnv } from '../lib/env.ts';
import { createDb } from './index.ts';

export async function migrateDatabase(db: NodePgDatabase<Record<string, never>>): Promise<void> {
  const migrationsFolder = path.resolve(import.meta.dirname, '../../drizzle');
  await migrate(db, { migrationsFolder });
}

async function main(): Promise<void> {
  loadDotEnv();
  const db = createDb(process.env.DATABASE_URL);
  try {
    await migrateDatabase(db);
    console.log('Migrations applied');
  } finally {
    await db.$client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
