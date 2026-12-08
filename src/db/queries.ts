import { randomInt } from 'node:crypto';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Db } from './index.ts';
import { PRICE_CURRENCY } from './mappers.ts';
import { airlines, bookings, cities, flights, passengers } from './schema.ts';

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

const originCities = alias(cities, 'origin_city');
const destinationCities = alias(cities, 'destination_city');

export interface FlightRow {
  id: string;
  flightNumber: string;
  airlineCode: string;
  airlineName: string;
  originCode: string;
  originName: string;
  originCountry: string;
  destinationCode: string;
  destinationName: string;
  destinationCountry: string;
  departureAt: Date;
  arrivalAt: Date;
  durationMinutes: number;
  priceAmount: number;
  seatsAvailable: number;
}

const flightSelection = {
  id: flights.id,
  flightNumber: flights.flightNumber,
  airlineCode: airlines.code,
  airlineName: airlines.name,
  originCode: originCities.code,
  originName: originCities.name,
  originCountry: originCities.country,
  destinationCode: destinationCities.code,
  destinationName: destinationCities.name,
  destinationCountry: destinationCities.country,
  departureAt: flights.departureAt,
  arrivalAt: flights.arrivalAt,
  durationMinutes: flights.durationMinutes,
  priceAmount: flights.priceAmount,
  seatsAvailable: flights.seatsAvailable,
};

function flightQuery(db: Db) {
  return db
    .select(flightSelection)
    .from(flights)
    .innerJoin(airlines, eq(flights.airlineCode, airlines.code))
    .innerJoin(originCities, eq(flights.originCode, originCities.code))
    .innerJoin(destinationCities, eq(flights.destinationCode, destinationCities.code));
}

export interface SearchFlightsParams {
  origin: string;
  destination: string;
  date: string;
  passengers: number;
}

export function searchFlights(db: Db, params: SearchFlightsParams): Promise<FlightRow[]> {
  // The departure day is compared in UTC — the same timezone the API serializes
  // departureAt in. A range keeps the composite index usable.
  const rangeStart = new Date(`${params.date}T00:00:00.000Z`);
  const rangeEnd = new Date(rangeStart.getTime() + 24 * 60 * 60 * 1000);

  return flightQuery(db)
    .where(
      and(
        eq(flights.originCode, params.origin),
        eq(flights.destinationCode, params.destination),
        gte(flights.departureAt, rangeStart),
        lt(flights.departureAt, rangeEnd),
        gte(flights.seatsAvailable, params.passengers),
      ),
    )
    .orderBy(asc(flights.departureAt));
}

export function getFlightById(db: Db, id: string): Promise<FlightRow | undefined> {
  return flightQuery(db)
    .where(eq(flights.id, id))
    .limit(1)
    .then((rows) => rows[0]);
}

export interface BookingPassengerInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  documentNumber: string;
}

export interface CreateBookingInput {
  contact: { email: string; phone: string };
  passengers: BookingPassengerInput[];
}

export interface BookingRecord {
  booking: typeof bookings.$inferSelect;
  passengers: BookingPassengerInput[];
  flight: FlightRow;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const MAX_CODE_ATTEMPTS = 5;

// Dictation-friendly alphabet: no 0/O and 1/I (course hint, real-world practice).
// Generated codes are a subset of the contract pattern ^[A-Z0-9]{6}$.
function generateBookingCode(): string {
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

// drizzle wraps query errors in DrizzleQueryError with the original pg error
// in .cause (session.js), so the unique-violation code lives one level deep.
// The only unique constraint inside this transaction is the bookings PK.
function isBookingCodeCollision(error: unknown): boolean {
  if (!(error instanceof DrizzleQueryError)) {
    return false;
  }

  const cause = error.cause as { code?: string } | undefined;
  return cause?.code === '23505';
}

export async function createBooking(
  db: Db,
  flight: FlightRow,
  input: CreateBookingInput,
): Promise<BookingRecord> {
  const totalPriceAmount = flight.priceAmount * input.passengers.length;
  const createdAt = new Date();
  let lastCollision: unknown;

  // A pre-check cannot guard against concurrent requests; the bookings PK
  // constraint is the source of truth. A unique violation aborts the whole
  // Postgres transaction, so the retry runs a brand-new transaction.
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const code = generateBookingCode();
    try {
      return await db.transaction(async (tx) => {
        const [booking] = await tx
          .insert(bookings)
          .values({
            code,
            status: 'confirmed',
            flightId: flight.id,
            totalPriceAmount,
            totalPriceCurrency: PRICE_CURRENCY,
            contactEmail: input.contact.email,
            contactPhone: input.contact.phone,
            createdAt,
          })
          .returning();

        await tx.insert(passengers).values(
          input.passengers.map((passenger) => ({
            bookingCode: code,
            ...passenger,
          })),
        );

        return { booking, passengers: input.passengers, flight };
      });
    } catch (error) {
      if (isBookingCodeCollision(error)) {
        // Silent retries would hide a systematically broken code generator
        console.warn(`[bookings] booking code collision on "${code}", retrying`);
        lastCollision = error;
        continue;
      }

      throw error;
    }
  }

  throw new Error('Could not generate a unique booking code', { cause: lastCollision });
}

// The course hint advises a standalone lower(last_name) index; this query shape
// never uses one — passengers are always scoped by booking_code (PK of bookings),
// so the match runs over a handful of rows of a single booking. The comparison
// still happens in the database via lower() on both sides.
export function findBookingForAccess(
  db: Db,
  code: string,
  lastName: string,
): Promise<typeof bookings.$inferSelect | undefined> {
  return db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.code, code),
        sql`exists (select 1 from passengers p where p.booking_code = ${bookings.code} and lower(p.last_name) = lower(${lastName}))`,
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
}

export function getPassengersByBookingCode(db: Db, code: string): Promise<BookingPassengerInput[]> {
  return db
    .select({
      firstName: passengers.firstName,
      lastName: passengers.lastName,
      dateOfBirth: passengers.dateOfBirth,
      documentNumber: passengers.documentNumber,
    })
    .from(passengers)
    .where(eq(passengers.bookingCode, code))
    .orderBy(asc(passengers.id));
}

export function cancelBooking(db: Db, code: string): Promise<typeof bookings.$inferSelect> {
  return db
    .update(bookings)
    .set({ status: 'cancelled' })
    .where(eq(bookings.code, code))
    .returning()
    .then((rows) => rows[0]);
}
