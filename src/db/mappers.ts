import type { CityRow } from './queries.ts';

export interface CityApi {
  code: string;
  name: string;
  country: string;
}

// Rows from the database are turned into API payloads only here, so the
// response shape cannot drift between endpoints
export function cityToApi(row: CityRow): CityApi {
  return { code: row.code, name: row.name, country: row.country };
}
