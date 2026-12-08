import type { FastifyInstance } from 'fastify';

import type { Db } from '../db/index.ts';
import { flightToApi } from '../db/mappers.ts';
import { getFlightById, searchFlights } from '../db/queries.ts';
import { notFound, ValidationError } from '../errors.ts';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PASSENGERS_PATTERN = /^\d+$/;
// seats_available is an int4 column; a passenger count beyond its maximum can
// never match, so the query is skipped entirely (also keeps pg parameters sane)
const INT4_LIMIT = 2147483648;

function requireString(value: unknown, name: string): string {
  // A repeated query parameter arrives as an array — the parameter was passed,
  // so "is required" would mislead the client about the actual problem
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new ValidationError(`Parameter "${name}" must be a single value`);
  }

  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`Parameter "${name}" is required`);
  }

  return value.trim();
}

function requireDate(value: unknown): string {
  const date = requireString(value, 'date');
  if (!DATE_PATTERN.test(date)) {
    throw new ValidationError(`Parameter "date" must be YYYY-MM-DD, got "${date}"`);
  }

  const [year, month, day] = date.split('-').map(Number);
  const roundTrip = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  if (roundTrip !== date) {
    throw new ValidationError(`Parameter "date" must be a real calendar date, got "${date}"`);
  }

  return date;
}

function parsePassengers(value: unknown): number {
  if (value === undefined || value === null) {
    return 1;
  }

  if (typeof value !== 'string' || !PASSENGERS_PATTERN.test(value)) {
    throw new ValidationError('Parameter "passengers" must be a positive integer');
  }

  const passengers = Number(value);
  if (passengers < 1) {
    throw new ValidationError('Parameter "passengers" must be a positive integer');
  }

  return passengers;
}

export function registerFlightsRoutes(app: FastifyInstance, db: Db | undefined): void {
  app.get('/api/flights', async (request) => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    const query = request.query as Record<string, unknown>;
    const origin = requireString(query.origin, 'origin');
    const destination = requireString(query.destination, 'destination');
    const date = requireDate(query.date);
    const passengers = parsePassengers(query.passengers);

    if (passengers >= INT4_LIMIT) {
      return [];
    }

    const rows = await searchFlights(db, { origin, destination, date, passengers });
    return rows.map(flightToApi);
  });

  app.get('/api/flights/:id', async (request) => {
    if (!db) {
      throw new Error('Database is not configured');
    }

    const { id } = request.params as { id: string };
    const row = await getFlightById(db, id);
    if (!row) {
      throw notFound('Рейс не найден');
    }

    return flightToApi(row);
  });
}
