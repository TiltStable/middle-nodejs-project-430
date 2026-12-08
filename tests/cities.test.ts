import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/index.ts';
import { migrateDatabase } from '../src/db/migrate.ts';
import { seedReferenceData, seedWindowUtc } from '../src/db/seed.ts';
import { airlines, cities, flights } from '../src/db/schema.ts';
import { createStaticDirFixture, type StaticDirFixture } from './helpers.ts';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set: the cities tests need PostgreSQL (see README)');
}

const db: Db = createDb(process.env.DATABASE_URL);
let staticDir: StaticDirFixture;
let window: string[];

beforeAll(async () => {
  window = seedWindowUtc();
  staticDir = createStaticDirFixture();
  await migrateDatabase(db);
  await seedReferenceData(db, window);
});

afterAll(async () => {
  // Close the pool first: it is the resource that can hang the vitest worker,
  // cleanup errors after that are loud and harmless
  await db.$client.end();
  staticDir.cleanup();
});

describe('cities', () => {
  it('GET /api/cities returns the 7 reference cities in the fixed order', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/cities' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.json()).toEqual([
      { code: 'MOW', name: 'Москва', country: 'Россия' },
      { code: 'LED', name: 'Санкт-Петербург', country: 'Россия' },
      { code: 'AER', name: 'Сочи', country: 'Россия' },
      { code: 'KZN', name: 'Казань', country: 'Россия' },
      { code: 'SVX', name: 'Екатеринбург', country: 'Россия' },
      { code: 'OVB', name: 'Новосибирск', country: 'Россия' },
      { code: 'KGD', name: 'Калининград', country: 'Россия' },
    ]);
  });

  it('seeding twice does not create duplicates', async () => {
    const flightsBefore = await db.$count(flights);
    const citiesBefore = await db.$count(cities);
    const airlinesBefore = await db.$count(airlines);

    await seedReferenceData(db);

    expect(await db.$count(flights)).toBe(flightsBefore);
    expect(await db.$count(cities)).toBe(citiesBefore);
    expect(await db.$count(airlines)).toBe(airlinesBefore);
  });

  it('keeps the 30-day window filled: 2-3 flights per ordered pair per day', async () => {
    const allFlights = await db.select().from(flights);
    const flightsInWindow = allFlights.filter((flight) =>
      window.includes(flight.departureAt.toISOString().slice(0, 10)),
    );

    const grouped = new Map<string, number>();
    for (const flight of flightsInWindow) {
      const day = flight.departureAt.toISOString().slice(0, 10);
      const key = `${flight.originCode}-${flight.destinationCode}-${day}`;
      grouped.set(key, (grouped.get(key) ?? 0) + 1);
    }

    const cityCodes = ['MOW', 'LED', 'AER', 'KZN', 'SVX', 'OVB', 'KGD'];
    const expectedGroups = new Set<string>();
    for (const day of window) {
      for (const origin of cityCodes) {
        for (const destination of cityCodes) {
          if (origin === destination) continue;
          expectedGroups.add(`${origin}-${destination}-${day}`);
        }
      }
    }

    expect(grouped.size).toBe(expectedGroups.size);
    for (const key of expectedGroups) {
      expect(grouped.get(key)).toBeGreaterThanOrEqual(2);
      expect(grouped.get(key)).toBeLessThanOrEqual(3);
    }
  });

  it('window flights satisfy every contract rule', async () => {
    const allFlights = await db.select().from(flights);
    const inWindow = allFlights.filter((flight) =>
      window.includes(flight.departureAt.toISOString().slice(0, 10)),
    );

    expect(inWindow.length).toBeGreaterThan(0);
    const airlineCodes = new Set(['SU', 'DP', 'S7', 'U6']);

    for (const flight of inWindow) {
      expect(flight.originCode).not.toBe(flight.destinationCode);
      expect(airlineCodes.has(flight.airlineCode)).toBe(true);
      expect(flight.flightNumber.startsWith(flight.airlineCode)).toBe(true);
      expect(flight.durationMinutes).toBeGreaterThanOrEqual(80);
      expect(flight.durationMinutes).toBeLessThanOrEqual(280);
      expect(flight.priceAmount).toBeGreaterThanOrEqual(3000);
      expect(flight.priceAmount).toBeLessThanOrEqual(8500);
      expect(flight.seatsAvailable).toBeGreaterThanOrEqual(10);
      expect(flight.seatsAvailable).toBeLessThanOrEqual(90);
      const durationMs = flight.arrivalAt.getTime() - flight.departureAt.getTime();
      expect(durationMs).toBe(flight.durationMinutes * 60_000);
    }
  });
});
