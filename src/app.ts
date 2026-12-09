import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import type { Db } from './db/index.ts';
import { FRAMEWORK_CODES, registerErrorHandler } from './errors.ts';
import { BOOKING_NOT_FOUND, registerBookingsRoutes } from './routes/bookings.ts';
import { registerCitiesRoutes } from './routes/cities.ts';
import { registerFlightsRoutes } from './routes/flights.ts';

// Lookup-shaped booking paths must answer with the unified anti-enumeration
// body even when the router itself misses the route: a code longer than
// maxParamLength or a trailing slash lands in the not-found handler
const BOOKING_LOOKUP_PATH = /^\/api\/bookings\/[^/]+\/?(?:cancel\/?)?(?:\?.*)?$/;

// The frameworkErrors reply generic is typed against route schemas that do not
// exist here — pin the runtime shape
function rawReply(reply: unknown): {
  code: (status: number) => { send: (payload: unknown) => unknown };
} {
  return reply as never;
}

export interface CreateAppOptions {
  publicDir?: string;
  logger?: boolean;
  db?: Db;
}

export function createApp(options: CreateAppOptions = {}) {
  const publicDir = options.publicDir ?? path.resolve(import.meta.dirname, '../public');
  // Fail fast: @fastify/static only warns about a missing root, and without the
  // built frontend every page would silently degrade to a plain-text 404
  if (!existsSync(publicDir) || !statSync(publicDir).isDirectory()) {
    throw new Error(`publicDir does not exist or is not a directory: ${publicDir}`);
  }

  const app = Fastify({
    logger: options.logger ?? true,
    // Fastify answers framework errors (a malformed URL, unsupported media
    // type) with a raw body that bypasses the error contract and the log —
    // wrap both into the same envelope and make them visible
    frameworkErrors(error, request, reply) {
      request.log.warn({ err: error }, 'framework error');
      // A lookup-shaped URL with any kind of framework failure (a URI longer
      // than maxParamLength, a malformed percent-encoding) is still just a
      // wrong code — the unified anti-enumeration body applies
      if (BOOKING_LOOKUP_PATH.test(request.url)) {
        return rawReply(reply).code(404).send({ code: 'not_found', message: BOOKING_NOT_FOUND });
      }

      const status = error.statusCode ?? 500;
      const envelope =
        status >= 500
          ? { code: 'internal_error', message: 'Внутренняя ошибка сервера' }
          : { code: FRAMEWORK_CODES[status] ?? 'error', message: 'Invalid request URL' };
      return rawReply(reply).code(status).send(envelope);
    },
  });

  app.register(fastifyStatic, { root: publicDir });

  app.get('/api/health', async () => ({ status: 'ok' }));

  // Temporary probe route for collector verification — removed in the next commit
  app.post('/boom', async () => {
    throw new Error('boom: probe unhandled error');
  });

  registerCitiesRoutes(app, options.db);
  registerFlightsRoutes(app, options.db);
  registerBookingsRoutes(app, options.db);

  registerErrorHandler(app);

  app.setNotFoundHandler((request, reply) => {
    if (BOOKING_LOOKUP_PATH.test(request.url)) {
      reply.code(404).send({ code: 'not_found', message: BOOKING_NOT_FOUND });

      return;
    }

    if (request.url.startsWith('/api/')) {
      reply.code(404).send({ code: 'not_found', message: 'Unknown endpoint' });

      return;
    }

    reply.sendFile('index.html');
  });

  return app;
}
