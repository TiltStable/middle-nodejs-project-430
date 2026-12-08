import { and, asc, eq, gte, lt } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Db } from './index.ts';
import { airlines, cities, flights } from './schema.ts';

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
