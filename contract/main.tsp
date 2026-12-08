import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "Flight Booking API" })
namespace FlightBookingApi;

model City {
  code: string;
  name: string;
  country?: string;
}

model Money {
  amount: integer;
  currency: "RUB";
}

model Airline {
  code: string;
  name: string;
}

model Flight {
  id: string;
  flightNumber: string;
  airline: Airline;
  origin: City;
  destination: City;
  departureAt: utcDateTime;
  arrivalAt: utcDateTime;
  durationMinutes: integer;
  price: Money;
  seatsAvailable: integer;
}

model Passenger {
  firstName: string;
  lastName: string;
  dateOfBirth: plainDate;
  documentNumber: string;
}

model Contact {
  email: string;
  phone: string;
}

model Booking {
  @pattern("^[A-Z0-9]{6}$")
  code: string;

  status: "confirmed" | "cancelled";
  flight: Flight;
  passengers: Passenger[];
  contact: Contact;
  totalPrice: Money;
  createdAt: utcDateTime;
}

model HealthResponse {
  status: "ok";
}

@error
model ValidationError {
  @statusCode statusCode: 400;
  code: "validation_error";
  message: string;
}

@error
model NotFoundError {
  @statusCode statusCode: 404;
  code: "not_found";
  message: string;
}

model CreateBookingRequest {
  flightId: string;
  contact: Contact;

  @minItems(1)
  passengers: Passenger[];
}

model CancelBookingRequest {
  lastName: string;
}

@route("/api/health")
interface Health {
  @get check(): HealthResponse;
}

@route("/api/cities")
interface Cities {
  @get list(): City[];
}

@route("/api/flights")
interface Flights {
  @get search(
    @query origin: string,
    @query destination: string,
    @query date: plainDate,
    @query passengers?: integer = 1,
  ): Flight[] | ValidationError;

  @get get(@path id: string): Flight | NotFoundError;
}

@route("/api/bookings")
interface Bookings {
  @post create(@body booking: CreateBookingRequest): {
    @statusCode statusCode: 201;
    ...Booking;
  } | ValidationError;

  @get get(@path code: string, @query lastName: string): Booking | NotFoundError;

  @route("{code}/cancel")
  @post cancel(@path code: string, @body request: CancelBookingRequest): Booking | NotFoundError;
}
