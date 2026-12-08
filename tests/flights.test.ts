import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/index.ts';
import { migrateDatabase } from '../src/db/migrate.ts';
import { seedReferenceData, seedWindowUtc } from '../src/db/seed.ts';
import { createStaticDirFixture, type StaticDirFixture } from './helpers.ts';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set: the flights tests need PostgreSQL (see README)');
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
  await db.$client.end();
  staticDir.cleanup();
});

describe('flight search', () => {
  it('searches flights by cities and departure date', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });
    const date = window[2];

    const response = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    const found = response.json();
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found.length).toBeLessThanOrEqual(3);

    for (const flight of found) {
      expect(flight.id).toMatch(/^fl_\d+_\d{8}_\d$/);
      expect(flight.airline).toEqual({ code: expect.any(String), name: expect.any(String) });
      expect(flight.origin).toEqual({ code: 'MOW', name: 'Москва', country: 'Россия' });
      expect(flight.destination).toEqual({
        code: 'LED',
        name: 'Санкт-Петербург',
        country: 'Россия',
      });
      // Departure must fall on the requested UTC day; arrival may cross midnight
      expect(flight.departureAt.slice(0, 10)).toBe(date);
      const durationMs =
        new Date(flight.arrivalAt).getTime() - new Date(flight.departureAt).getTime();
      expect(durationMs).toBe(flight.durationMinutes * 60_000);
      expect(flight.price).toEqual({ amount: expect.any(Number), currency: 'RUB' });
      expect(flight.price.amount).toBeGreaterThanOrEqual(3000);
      expect(flight.price.amount).toBeLessThanOrEqual(8500);
      expect(flight.seatsAvailable).toBeGreaterThanOrEqual(10);
      expect(flight.seatsAvailable).toBeLessThanOrEqual(90);
    }

    const departures = found.map((flight: { departureAt: string }) => flight.departureAt);
    expect(departures).toEqual([...departures].sort());
  });

  it('returns an empty array for same origin and destination', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    const response = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=MOW&date=${window[2]}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('returns an empty array for an unknown city code', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    const response = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=XXX&destination=YYY&date=${window[2]}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('returns an empty array for a date outside the seeded window', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });
    const farDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const response = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${farDate}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('returns 400 when date is missing', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    const response = await app.inject({
      method: 'GET',
      url: '/api/flights?origin=MOW&destination=LED',
    });
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('validation_error');
    expect(typeof response.json().message).toBe('string');
  });

  it('returns 400 for a malformed date', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    for (const date of ['2026-13-01', '2026-02-31', 'garbage']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe('validation_error');
    }
    await app.close();
  });

  it('returns 400 for invalid passengers', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    for (const passengers of ['0', '-3', 'abc', '2.5']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/flights?origin=MOW&destination=LED&date=${window[2]}&passengers=${passengers}`,
      });

      expect(response.statusCode, `passengers=${passengers}`).toBe(400);
      expect(response.json().code).toBe('validation_error');
    }
    await app.close();
  });

  it('filters flights by seats availability', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });
    const date = window[2];

    const search = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
    });
    const all = search.json();
    const maxSeats = Math.max(
      ...all.map((flight: { seatsAvailable: number }) => flight.seatsAvailable),
    );

    const withMax = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${date}&passengers=${maxSeats}`,
    });
    expect(withMax.statusCode).toBe(200);
    for (const flight of withMax.json()) {
      expect(flight.seatsAvailable).toBe(maxSeats);
    }
    expect(withMax.json().length).toBeGreaterThanOrEqual(1);

    const beyond = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${date}&passengers=${maxSeats + 1}`,
    });
    await app.close();

    expect(beyond.statusCode).toBe(200);
    expect(beyond.json()).toEqual([]);
  });

  it('returns a flight by id in the same shape as search', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });
    const date = window[2];

    const search = await app.inject({
      method: 'GET',
      url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
    });
    const found = search.json()[0];

    const response = await app.inject({ method: 'GET', url: `/api/flights/${found.id}` });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(found);
  });

  it('returns 404 for an unknown flight id', async () => {
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/flights/NOPE' });
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: 'Рейс не найден' });
  });
});
