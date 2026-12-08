import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/index.ts';
import { migrateDatabase } from '../src/db/migrate.ts';
import { seedReferenceData, seedWindowUtc } from '../src/db/seed.ts';
import { createStaticDirFixture, type StaticDirFixture } from './helpers.ts';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set: the booking lookup tests need PostgreSQL (see README)');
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

async function makeApp() {
  return createApp({ publicDir: staticDir.dir, db, logger: false });
}

async function createBooking(app: Awaited<ReturnType<typeof makeApp>>, lastName = 'Петров') {
  const date = window[2];
  const search = await app.inject({
    method: 'GET',
    url: `/api/flights?origin=MOW&destination=LED&date=${date}`,
  });
  const flight = search.json()[0];
  const response = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: {
      flightId: flight.id,
      contact: CONTACT,
      passengers: [{ ...PASSENGER, lastName }],
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

const NOT_FOUND_BODY = { code: 'not_found', message: 'Бронь не найдена' };

describe('booking lookup and cancellation', () => {
  it('finds a booking by code and last name', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const response = await app.inject({
      method: 'GET',
      url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent('Петров')}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(booking);
  });

  it('finds a booking with a different-case last name', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    for (const lastName of ['ПЕТРОВ', 'петров', 'пеТрОв']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent(lastName)}`,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().code).toBe(booking.code);
    }
    await app.close();
  });

  it('finds a booking when the last name has outer spaces', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const response = await app.inject({
      method: 'GET',
      url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent('  Петров  ')}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json().code).toBe(booking.code);
  });

  it('finds a booking with a lowercase code', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const response = await app.inject({
      method: 'GET',
      url: `/api/bookings/${booking.code.toLowerCase()}?lastName=${encodeURIComponent('Петров')}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json().code).toBe(booking.code);
  });

  it('returns the same 404 body for every failure path', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const bodies: unknown[] = [
      // view: wrong last name
      (
        await app.inject({
          method: 'GET',
          url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent('Сидоров')}`,
        })
      ).json(),
      // view: missing last name
      (await app.inject({ method: 'GET', url: `/api/bookings/${booking.code}` })).json(),
      // view: empty last name
      (await app.inject({ method: 'GET', url: `/api/bookings/${booking.code}?lastName=` })).json(),
      // view: repeated last name
      (
        await app.inject({
          method: 'GET',
          url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent('Петров')}&lastName=${encodeURIComponent('Сидоров')}`,
        })
      ).json(),
      // view: unknown code
      (
        await app.inject({
          method: 'GET',
          url: `/api/bookings/ZZZZZZ?lastName=${encodeURIComponent('Петров')}`,
        })
      ).json(),
      // view: malformed code
      (
        await app.inject({
          method: 'GET',
          url: `/api/bookings/nope?lastName=${encodeURIComponent('Петров')}`,
        })
      ).json(),
      // cancel: wrong last name
      (
        await app.inject({
          method: 'POST',
          url: `/api/bookings/${booking.code}/cancel`,
          payload: { lastName: 'Сидоров' },
        })
      ).json(),
      // cancel: missing last name
      (
        await app.inject({
          method: 'POST',
          url: `/api/bookings/${booking.code}/cancel`,
          payload: {},
        })
      ).json(),
      // cancel: repeated last name
      (
        await app.inject({
          method: 'POST',
          url: `/api/bookings/${booking.code}/cancel`,
          payload: { lastName: ['Петров', 'Сидоров'] },
        })
      ).json(),
      // cancel: unknown code
      (
        await app.inject({
          method: 'POST',
          url: '/api/bookings/ZZZZZZ/cancel',
          payload: { lastName: 'Петров' },
        })
      ).json(),
    ];
    await app.close();

    for (const [index, body] of bodies.entries()) {
      expect(body, `failure path ${index}`).toEqual(NOT_FOUND_BODY);
    }
  });

  it('cancels a booking and returns it with cancelled status', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const response = await app.inject({
      method: 'POST',
      url: `/api/bookings/${booking.code}/cancel`,
      payload: { lastName: 'Петров' },
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    const cancelled = response.json();
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.code).toBe(booking.code);
    expect(cancelled.flight).toEqual(booking.flight);
    expect(cancelled.passengers).toEqual(booking.passengers);
    expect(cancelled.totalPrice).toEqual(booking.totalPrice);
    expect(cancelled.contact).toEqual(booking.contact);
  });

  it('returns cancelled again on re-cancel', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    const first = await app.inject({
      method: 'POST',
      url: `/api/bookings/${booking.code}/cancel`,
      payload: { lastName: 'Петров' },
    });
    const second = await app.inject({
      method: 'POST',
      url: `/api/bookings/${booking.code}/cancel`,
      payload: { lastName: 'Петров' },
    });
    await app.close();

    expect(first.statusCode).toBe(200);
    expect(first.json().status).toBe('cancelled');
    expect(second.statusCode).toBe(200);
    expect(second.json().status).toBe('cancelled');
  });

  it('keeps the booking visible with cancelled status after cancellation', async () => {
    const app = await makeApp();
    const booking = await createBooking(app);

    await app.inject({
      method: 'POST',
      url: `/api/bookings/${booking.code}/cancel`,
      payload: { lastName: 'Петров' },
    });
    const response = await app.inject({
      method: 'GET',
      url: `/api/bookings/${booking.code}?lastName=${encodeURIComponent('Петров')}`,
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('cancelled');
  });

  it('returns the unified 404 body for lookup-shaped paths the router misses', async () => {
    const app = await makeApp();

    // Codes longer than the router's maxParamLength bypass the route and land
    // in the not-found handler; trailing slashes are the same class of miss
    const longCode = 'A'.repeat(300);
    const trailingSlash = await app.inject({
      method: 'GET',
      url: `/api/bookings/${'A'.repeat(6)}/?lastName=${encodeURIComponent('Петров')}`,
    });
    const overlong = await app.inject({
      method: 'GET',
      url: `/api/bookings/${longCode}?lastName=${encodeURIComponent('Петров')}`,
    });
    const overlongCancel = await app.inject({
      method: 'POST',
      url: `/api/bookings/${longCode}/cancel`,
      payload: { lastName: 'Петров' },
    });
    await app.close();

    for (const [index, response] of [trailingSlash, overlong, overlongCancel].entries()) {
      expect(response.statusCode, `path ${index}`).toBe(404);
      expect(response.json(), `path ${index}`).toEqual(NOT_FOUND_BODY);
    }
  });

  it('answers framework errors like a malformed URL in the error contract', async () => {
    const app = await makeApp();

    const response = await app.inject({ method: 'GET', url: '/api/bookings/%ZZ?lastName=x' });
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: 'Бронь не найдена' });
  });
});
