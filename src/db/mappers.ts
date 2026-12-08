import type { CityRow, FlightRow } from './queries.ts';

export interface CityApi {
  code: string;
  name: string;
  country: string;
}

// Rows from the database are turned into API payloads only here, so the
// response shape cannot drift between endpoints
export function cityToApi(row: CityRow): CityApi {
  return { code: row.code, name: row.name, country: row.country };
}

export interface FlightApi {
  id: string;
  flightNumber: string;
  airline: { code: string; name: string };
  origin: CityApi;
  destination: CityApi;
  departureAt: string;
  arrivalAt: string;
  durationMinutes: number;
  price: { amount: number; currency: string };
  seatsAvailable: number;
}

const PRICE_CURRENCY = 'RUB';

export function flightToApi(row: FlightRow): FlightApi {
  return {
    id: row.id,
    flightNumber: row.flightNumber,
    airline: { code: row.airlineCode, name: row.airlineName },
    origin: {
      code: row.originCode,
      name: row.originName,
      country: row.originCountry,
    },
    destination: {
      code: row.destinationCode,
      name: row.destinationName,
      country: row.destinationCountry,
    },
    departureAt: row.departureAt.toISOString(),
    arrivalAt: row.arrivalAt.toISOString(),
    durationMinutes: row.durationMinutes,
    price: { amount: row.priceAmount, currency: PRICE_CURRENCY },
    seatsAvailable: row.seatsAvailable,
  };
}
