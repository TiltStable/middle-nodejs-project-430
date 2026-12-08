import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

// drizzle() returns the database handle intersected with { $client: Pool };
// keeping the intersection lets scripts close the pool via db.$client.end()
export type Db = NodePgDatabase<Record<string, never>> & { $client: Pool };

export function createDb(databaseUrl: string | undefined): Db {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set');
  }

  const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  // A dying idle client emits 'error' on the pool; without a listener Node
  // treats it as an uncaught exception and the whole process dies. In-flight
  // query errors reach the error handler through pg-pool's own wrapping.
  pool.on('error', (error) => {
    console.error('[pg pool] idle client error:', error);
  });
  return drizzle(pool);
}
