import { check, date, index, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const bookingStatus = pgEnum('booking_status', ['confirmed', 'cancelled']);

export const cities = pgTable('cities', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  // Display order: the frontend fills Откуда/Куда from the first two rows
  sortOrder: integer('sort_order').notNull(),
});

export const airlines = pgTable('airlines', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
});

export const flights = pgTable(
  'flights',
  {
    id: text('id').primaryKey(),
    airlineCode: text('airline_code')
      .notNull()
      .references(() => airlines.code),
    flightNumber: text('flight_number').notNull(),
    originCode: text('origin_code')
      .notNull()
      .references(() => cities.code),
    destinationCode: text('destination_code')
      .notNull()
      .references(() => cities.code),
    departureAt: timestamp('departure_at', { withTimezone: true }).notNull(),
    arrivalAt: timestamp('arrival_at', { withTimezone: true }).notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    priceAmount: integer('price_amount').notNull(),
    seatsAvailable: integer('seats_available').notNull(),
  },
  (table) => [
    check('flights_duration_range', sql`${table.durationMinutes} between 80 and 280`),
    check('flights_price_range', sql`${table.priceAmount} between 3000 and 8500`),
    check('flights_seats_range', sql`${table.seatsAvailable} between 10 and 90`),
    index('flights_search_idx').on(table.originCode, table.destinationCode, table.departureAt),
    index('flights_seats_idx').on(table.seatsAvailable),
  ],
);

export const bookings = pgTable('bookings', {
  code: text('code').primaryKey(),
  status: bookingStatus('status').notNull(),
  flightId: text('flight_id')
    .notNull()
    .references(() => flights.id),
  totalPriceAmount: integer('total_price_amount').notNull(),
  totalPriceCurrency: text('total_price_currency').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const passengers = pgTable(
  'passengers',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    bookingCode: text('booking_code')
      .notNull()
      .references(() => bookings.code),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    // String mode: the contract requires the exact YYYY-MM-DD date, and a JS Date
    // would shift it to the process timezone when serialized
    dateOfBirth: date('date_of_birth', { mode: 'string' }).notNull(),
    documentNumber: text('document_number').notNull(),
  },
  (table) => [index('passengers_booking_code_idx').on(table.bookingCode)],
);
