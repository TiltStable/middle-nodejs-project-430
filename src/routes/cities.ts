import type { FastifyInstance } from 'fastify';

import type { Db } from '../db/index.ts';
import { cityToApi } from '../db/mappers.ts';
import { listCities } from '../db/queries.ts';

export function registerCitiesRoutes(app: FastifyInstance, db: Db | undefined): void {
  app.get('/api/cities', async () => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    const rows = await listCities(db);
    return rows.map(cityToApi);
  });
}
