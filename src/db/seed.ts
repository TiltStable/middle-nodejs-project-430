import { pathToFileURL } from 'node:url';

import { sql } from 'drizzle-orm';

import type { Db } from './index.ts';
import { createDb } from './index.ts';
import { airlines, cities, flights } from './schema.ts';
import { loadDotEnv } from '../lib/env.ts';

const SEED_DAYS = 30;
const INSERT_CHUNK = 500;

const REFERENCE_CITIES = [
  { code: 'MOW', name: 'Москва', country: 'Россия', sortOrder: 1 },
  { code: 'LED', name: 'Санкт-Петербург', country: 'Россия', sortOrder: 2 },
  { code: 'AER', name: 'Сочи', country: 'Россия', sortOrder: 3 },
  { code: 'KZN', name: 'Казань', country: 'Россия', sortOrder: 4 },
  { code: 'SVX', name: 'Екатеринбург', country: 'Россия', sortOrder: 5 },
  { code: 'OVB', name: 'Новосибирск', country: 'Россия', sortOrder: 6 },
  { code: 'KGD', name: 'Калининград', country: 'Россия', sortOrder: 7 },
];

const REFERENCE_AIRLINES = [
  { code: 'SU', name: 'Аэрофлот' },
  { code: 'DP', name: 'Победа' },
  { code: 'S7', name: 'S7 Airlines' },
  { code: 'U6', name: 'Уральские авиалинии' },
];

// UTC date anchor, identical to the frontend: it searches flights for
// new Date().toISOString().slice(0, 10) — the UTC today, not the local one.
// A local-timezone anchor would leave the frontend's "today" outside the window
// on machines east of UTC between 00:00 and 03:00 local time.
export function seedWindowUtc(): string[] {
  const window: string[] = [];
  const now = new Date();
  for (let offset = 0; offset < SEED_DAYS; offset++) {
    const day = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    window.push(day.toISOString().slice(0, 10));
  }
  return window;
}

function departureDate(day: string, hour: number, minute: number): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date, hour, minute));
}

export interface SeedSummary {
  citiesUpserted: number;
  airlinesUpserted: number;
  flightsInserted: number;
  flightsSkipped: number;
}

// The window is a parameter (defaulted to the current UTC window) so callers
// can share one anchor between seeding and assertions — re-deriving it later
// would race the UTC midnight in tests
export async function seedReferenceData(
  db: Db,
  window: string[] = seedWindowUtc(),
): Promise<SeedSummary> {
  // Reference data is fixed by the course: an upsert applies any changes to it
  // on an already-seeded database instead of silently skipping them
  const upsertedCities = await db
    .insert(cities)
    .values(REFERENCE_CITIES)
    .onConflictDoUpdate({
      target: cities.code,
      set: {
        name: sql`excluded.name`,
        country: sql`excluded.country`,
        sortOrder: sql`excluded.sort_order`,
      },
    })
    .returning({ code: cities.code });
  const upsertedAirlines = await db
    .insert(airlines)
    .values(REFERENCE_AIRLINES)
    .onConflictDoUpdate({
      target: airlines.code,
      set: { name: sql`excluded.name` },
    })
    .returning({ code: airlines.code });

  const pairRows: { origin: string; destination: string; pairIdx: number }[] = [];
  let pairIdx = 0;
  for (const origin of REFERENCE_CITIES) {
    for (const destination of REFERENCE_CITIES) {
      if (origin.code === destination.code) continue;
      pairRows.push({ origin: origin.code, destination: destination.code, pairIdx });
      pairIdx += 1;
    }
  }

  const rows: (typeof flights.$inferInsert)[] = [];
  for (const pair of pairRows) {
    for (const [dayOffset, day] of window.entries()) {
      const perDay = 2 + ((pair.pairIdx + dayOffset) % 2);
      for (let slot = 0; slot < perDay; slot++) {
        const airline =
          REFERENCE_AIRLINES[(pair.pairIdx + dayOffset + slot) % REFERENCE_AIRLINES.length];
        const durationMinutes = 80 + ((pair.pairIdx * 11 + dayOffset * 5 + slot * 13) % 201);
        const hour = 6 + ((pair.pairIdx * 3 + dayOffset * 7 + slot * 5) % 17);
        const minute = ((pair.pairIdx + slot * 15 + dayOffset * 25) % 4) * 15;
        const departureAt = departureDate(day, hour, minute);
        rows.push({
          id: `fl_${pair.pairIdx}_${day.replaceAll('-', '')}_${slot}`,
          airlineCode: airline.code,
          flightNumber: `${airline.code}${1000 + ((pair.pairIdx * 17 + dayOffset * 7 + slot * 3) % 9000)}`,
          originCode: pair.origin,
          destinationCode: pair.destination,
          departureAt,
          arrivalAt: new Date(departureAt.getTime() + durationMinutes * 60_000),
          durationMinutes,
          priceAmount: 3000 + ((pair.pairIdx * 19 + dayOffset * 13 + slot * 29) % 5501),
          seatsAvailable: 10 + ((pair.pairIdx * 7 + dayOffset * 3 + slot * 11) % 81),
        });
      }
    }
  }

  let flightsInserted = 0;
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const inserted = await db
      .insert(flights)
      .values(rows.slice(start, start + INSERT_CHUNK))
      .onConflictDoNothing()
      .returning({ id: flights.id });
    flightsInserted += inserted.length;
  }

  return {
    citiesUpserted: upsertedCities.length,
    airlinesUpserted: upsertedAirlines.length,
    flightsInserted,
    flightsSkipped: rows.length - flightsInserted,
  };
}

async function main(): Promise<void> {
  loadDotEnv();
  const db = createDb(process.env.DATABASE_URL);
  try {
    const summary = await seedReferenceData(db);
    console.log(
      `Reference data seeded: cities upserted ${summary.citiesUpserted}, airlines upserted ${summary.airlinesUpserted}, flights inserted ${summary.flightsInserted}, skipped ${summary.flightsSkipped}`,
    );
  } finally {
    await db.$client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
