import type { FastifyInstance } from 'fastify';

import type { Db } from '../db/index.ts';
import { bookingToApi } from '../db/mappers.ts';
import {
  cancelBooking,
  createBooking,
  findBookingForAccess,
  getFlightById,
  getPassengersByBookingCode,
} from '../db/queries.ts';
import { notFound, ValidationError } from '../errors.ts';
import { requireDateString, requireString } from '../lib/validation.ts';

// Anti-enumeration: every lookup failure returns the identical body, so a wrong
// code and a wrong last name are indistinguishable
export const BOOKING_NOT_FOUND = 'Бронь не найдена';

function bookingNotFound() {
  return notFound(BOOKING_NOT_FOUND);
}

// Codes are stored uppercase; the URL may carry any case (ab1234 finds AB1234)
function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

function requireContact(value: unknown): { email: string; phone: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError('Field "contact" must be an object');
  }

  const contact = value as Record<string, unknown>;
  return {
    email: requireString(contact.email, 'contact.email'),
    phone: requireString(contact.phone, 'contact.phone'),
  };
}

export interface BookingPassengerInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  documentNumber: string;
}

function requirePassengers(value: unknown): BookingPassengerInput[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ValidationError('Field "passengers" must be a non-empty array');
  }

  return value.map((element, index) => {
    if (typeof element !== 'object' || element === null || Array.isArray(element)) {
      throw new ValidationError(`Field "passengers[${index}]" must be an object`);
    }

    const passenger = element as Record<string, unknown>;
    return {
      firstName: requireString(passenger.firstName, `passengers[${index}].firstName`),
      lastName: requireString(passenger.lastName, `passengers[${index}].lastName`),
      dateOfBirth: requireDateString(passenger.dateOfBirth, `passengers[${index}].dateOfBirth`),
      documentNumber: requireString(
        passenger.documentNumber,
        `passengers[${index}].documentNumber`,
      ),
    };
  });
}

export function registerBookingsRoutes(app: FastifyInstance, db: Db | undefined): void {
  app.post('/api/bookings', async (request, reply) => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    const body = request.body as unknown;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new ValidationError('Request body must be a JSON object');
    }

    const fields = body as Record<string, unknown>;
    const flightId = requireString(fields.flightId, 'flightId');
    const contact = requireContact(fields.contact);
    const passengers = requirePassengers(fields.passengers);

    const flight = await getFlightById(db, flightId);
    if (!flight) {
      throw new ValidationError('Unknown flightId');
    }

    const booking = await createBooking(db, flight, { contact, passengers });
    reply.code(201);
    return bookingToApi(booking.booking, booking.flight, booking.passengers);
  });

  app.get('/api/bookings/:code', async (request) => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    const query = request.query as Record<string, unknown>;
    // Missing or invalid lastName is indistinguishable from a wrong one —
    // the same unified 404 keeps booking codes unenumerable
    if (typeof query.lastName !== 'string' || query.lastName.trim().length === 0) {
      throw bookingNotFound();
    }

    const code = normalizeCode((request.params as { code: string }).code);
    const booking = await findBookingForAccess(db, code, query.lastName.trim());
    if (!booking) {
      throw bookingNotFound();
    }

    const passengers = await getPassengersByBookingCode(db, code);
    const flight = await getFlightById(db, booking.flightId);
    if (!flight) {
      // Unreachable through the API: flights are never deleted and the booking
      // references one by FK — surface it loudly instead of a misleading 404
      throw new Error(`Booking ${booking.code} references missing flight ${booking.flightId}`);
    }

    return bookingToApi(booking, flight, passengers);
  });

  app.post('/api/bookings/:code/cancel', async (request) => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    // Broken JSON bodies are answered by the framework with 400 (outside the
    // lookup contract); a JSON object without a usable lastName gets the same
    // unified 404 as every other failure
    const body = request.body as unknown;
    let lastName: unknown;
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
      lastName = (body as Record<string, unknown>).lastName;
    }
    if (typeof lastName !== 'string' || lastName.trim().length === 0) {
      throw bookingNotFound();
    }

    const code = normalizeCode((request.params as { code: string }).code);
    const booking = await findBookingForAccess(db, code, lastName.trim());
    if (!booking) {
      throw bookingNotFound();
    }

    // Re-cancel is allowed: the update sets the same cancelled status again
    const cancelled = await cancelBooking(db, code);
    const passengers = await getPassengersByBookingCode(db, code);
    const flight = await getFlightById(db, cancelled.flightId);
    if (!flight) {
      throw new Error(`Booking ${cancelled.code} references missing flight ${cancelled.flightId}`);
    }

    return bookingToApi(cancelled, flight, passengers);
  });
}
