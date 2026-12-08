import type { FastifyInstance } from 'fastify';

import type { Db } from '../db/index.ts';
import { bookingToApi } from '../db/mappers.ts';
import { createBooking, getFlightById } from '../db/queries.ts';
import { ValidationError } from '../errors.ts';
import { requireDateString, requireString } from '../lib/validation.ts';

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
}
