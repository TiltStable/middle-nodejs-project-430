import { asc } from 'drizzle-orm';

import type { Db } from './index.ts';
import { cities } from './schema.ts';

export interface CityRow {
  code: string;
  name: string;
  country: string;
}

export function listCities(db: Db): Promise<CityRow[]> {
  return db
    .select({ code: cities.code, name: cities.name, country: cities.country })
    .from(cities)
    .orderBy(asc(cities.sortOrder));
}
