import type { FastifyInstance } from 'fastify';

import type { Db } from '../db/index.ts';
import { flightToApi } from '../db/mappers.ts';
import { getFlightById, searchFlights } from '../db/queries.ts';
import { notFound, ValidationError } from '../errors.ts';
import { requireDateString, requireString } from '../lib/validation.ts';

const PASSENGERS_PATTERN = /^\d+$/;
// seats_available is an int4 column; a passenger count beyond its maximum can
// never match, so the query is skipped entirely (also keeps pg parameters sane)
const INT4_LIMIT = 2147483648;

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
    const date = requireDateString(query.date, 'date');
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
