import { describe, expect, it, vi } from 'vitest';

import { DrizzleQueryError } from 'drizzle-orm';

import type { Db } from '../src/db/index.ts';
import { createBooking, type CreateBookingInput } from '../src/db/queries.ts';
import type { FlightRow } from '../src/db/queries.ts';

const FLIGHT: FlightRow = {
  id: 'fl_1_20260101_0',
  flightNumber: 'SU1000',
  airlineCode: 'SU',
  airlineName: 'Аэрофлот',
  originCode: 'MOW',
  originName: 'Москва',
  originCountry: 'Россия',
  destinationCode: 'LED',
  destinationName: 'Санкт-Петербург',
  destinationCountry: 'Россия',
  departureAt: new Date('2026-01-01T06:00:00.000Z'),
  arrivalAt: new Date('2026-01-01T08:00:00.000Z'),
  durationMinutes: 120,
  priceAmount: 3000,
  seatsAvailable: 50,
};

const INPUT: CreateBookingInput = {
  contact: { email: 'ivan@example.com', phone: '+79991234567' },
  passengers: [
    { firstName: 'Иван', lastName: 'Петров', dateOfBirth: '1990-05-20', documentNumber: '1' },
  ],
};

function makeCollision(): DrizzleQueryError {
  return new DrizzleQueryError(
    'insert into bookings',
    [],
    Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }),
  );
}

// createBooking retries a WHOLE new transaction on a bookings-PK collision
// (23505 aborts the current transaction in Postgres). The fake counts
// transaction calls and fails the first N of them with a collision.
function makeFakeDb(failFirst: number): { db: Db; txCalls: () => number } {
  let calls = 0;
  const db = {
    transaction: async (run: (tx: never) => Promise<unknown>) => {
      calls += 1;
      const fail = calls <= failFirst;
      const tx = {
        insert: () => ({
          values: () => ({
            returning: async () => {
              if (fail) {
                throw makeCollision();
              }

              return [{ code: 'AAAAAA', status: 'confirmed' }];
            },
          }),
        }),
      };
      return await run(tx as never);
    },
  };

  return { db: db as unknown as Db, txCalls: () => calls };
}

describe('createBooking code collision retry', () => {
  it('retries with a new code after a collision and succeeds', async () => {
    const { db, txCalls } = makeFakeDb(1);

    const record = await createBooking(db, FLIGHT, INPUT);

    expect(txCalls()).toBe(2);
    expect(record.booking.code).toBe('AAAAAA');
  });

  it('logs a collision before retrying', async () => {
    const { db } = makeFakeDb(1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await createBooking(db, FLIGHT, INPUT);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('collision');
    warn.mockRestore();
  });

  it('throws its own error after exhausting all attempts', async () => {
    const { db, txCalls } = makeFakeDb(99);

    const outcome = createBooking(db, FLIGHT, INPUT);

    await expect(outcome).rejects.toThrow('Could not generate a unique booking code');
    await outcome.catch(() => {}); // settle the rejection for the assertions below
    await expect(outcome).rejects.toMatchObject({
      cause: expect.anything(),
    });
    expect(txCalls()).toBe(5);
    await expect(outcome).rejects.toBeInstanceOf(Error);
  });

  it('does not retry on a non-collision database failure', async () => {
    let calls = 0;
    const db = {
      transaction: async () => {
        calls += 1;
        throw new Error('connection refused');
      },
    } as unknown as Db;

    await expect(createBooking(db, FLIGHT, INPUT)).rejects.toThrow('connection refused');
    expect(calls).toBe(1);
  });
});
