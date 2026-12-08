import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/index.ts';
import { migrateDatabase } from '../src/db/migrate.ts';
import { seedReferenceData, seedWindowUtc } from '../src/db/seed.ts';
import { bookings } from '../src/db/schema.ts';
import { createStaticDirFixture, type StaticDirFixture } from './helpers.ts';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set: the bookings tests need PostgreSQL (see README)');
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

const CONTACT = { email: 'ivan@example.com', phone: '+79991234567' };
const PASSENGER = {
  firstName: 'Иван',
  lastName: 'Петров',
  dateOfBirth: '1990-05-20',
  documentNumber: '1',
};
const SECOND_PASSENGER = {
  firstName: 'Анна',
  lastName: 'Смирнова',
  dateOfBirth: '1985-11-02',
  documentNumber: '4509 123456',
};

async function makeApp() {
  return createApp({ publicDir: staticDir.dir, db, logger: false });
}

async function searchOneFlight(app: Awaited<ReturnType<typeof makeApp>>, date: string) {
  const search = await app.inject({
    method: 'GET',
    url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
  });
  expect(search.statusCode).toBe(200);
  return search.json()[0];
}

describe('bookings', () => {
  it('creates a booking with one passenger', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: { flightId: flight.id, contact: CONTACT, passengers: [PASSENGER] },
    });
    await app.close();

    // 201 is part of the contract, not interchangeable with 200
    expect(response.statusCode).toBe(201);
    const booking = response.json();
    expect(booking.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(booking.status).toBe('confirmed');
    expect(booking.totalPrice).toEqual({ amount: flight.price.amount, currency: 'RUB' });
    expect(booking.flight).toEqual(flight);
    expect(booking.passengers).toEqual([PASSENGER]);
    expect(booking.contact).toEqual(CONTACT);
    expect(booking.createdAt.endsWith('Z')).toBe(true);
  });

  it('doubles totalPrice for two passengers', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: {
        flightId: flight.id,
        contact: CONTACT,
        passengers: [PASSENGER, SECOND_PASSENGER],
      },
    });
    await app.close();

    expect(response.statusCode).toBe(201);
    const booking = response.json();
    expect(booking.totalPrice.amount).toBe(flight.price.amount * 2);
    expect(booking.passengers).toEqual([PASSENGER, SECOND_PASSENGER]);
  });

  it('returns 400 for an empty or missing passengers list', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    for (const passengers of [[], undefined]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/bookings',
        payload: { flightId: flight.id, contact: CONTACT, passengers },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe('validation_error');
    }
    await app.close();
  });

  it('returns 400 for a missing or empty required field', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    const cases = [
      { label: 'no contact', payload: { flightId: flight.id, passengers: [PASSENGER] } },
      {
        label: 'empty email',
        payload: {
          flightId: flight.id,
          contact: { ...CONTACT, email: '' },
          passengers: [PASSENGER],
        },
      },
      {
        label: 'passenger without lastName',
        payload: {
          flightId: flight.id,
          contact: CONTACT,
          passengers: [{ ...PASSENGER, lastName: undefined }],
        },
      },
      { label: 'no flightId', payload: { contact: CONTACT, passengers: [PASSENGER] } },
      {
        label: 'empty flightId',
        payload: { flightId: '', contact: CONTACT, passengers: [PASSENGER] },
      },
    ];

    for (const { payload } of cases) {
      const response = await app.inject({ method: 'POST', url: '/api/bookings', payload });
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe('validation_error');
    }
    await app.close();
  });

  it('returns 400 — not 404 — for an unknown flight', async () => {
    const app = await makeApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: { flightId: 'fl_nope', contact: CONTACT, passengers: [PASSENGER] },
    });
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('validation_error');
  });

  it('returns 400 for a malformed dateOfBirth before touching the database', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    for (const dateOfBirth of ['garbage', '1990-13-01', '1990-02-31']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/bookings',
        payload: {
          flightId: flight.id,
          contact: CONTACT,
          passengers: [{ ...PASSENGER, dateOfBirth }],
        },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe('validation_error');
    }
    await app.close();
  });

  it('ignores a client-sent totalPrice', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: {
        flightId: flight.id,
        contact: CONTACT,
        passengers: [PASSENGER],
        totalPrice: { amount: 1, currency: 'RUB' },
      },
    });
    await app.close();

    expect(response.statusCode).toBe(201);
    expect(response.json().totalPrice.amount).toBe(flight.price.amount);
  });

  it('stores the booking in the database', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: { flightId: flight.id, contact: CONTACT, passengers: [PASSENGER] },
    });
    const booking = response.json();
    await app.close();

    const rows = await db.select().from(bookings);
    const stored = rows.filter((row) => row.code === booking.code);
    expect(stored.length).toBe(1);
    expect(stored[0].status).toBe('confirmed');
    expect(stored[0].totalPriceAmount).toBe(flight.price.amount);
    expect(stored[0].flightId).toBe(flight.id);
  });

  it('does not decrement seats on booking', async () => {
    const app = await makeApp();
    const flight = await searchOneFlight(app, window[2]);
    const before = flight.seatsAvailable;

    const response = await app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: { flightId: flight.id, contact: CONTACT, passengers: [PASSENGER] },
    });
    expect(response.statusCode).toBe(201);

    const updated = (await app.inject({ method: 'GET', url: `/api/flights/${flight.id}` })).json();
    await app.close();

    expect(updated.seatsAvailable).toBe(before);
  });
});
