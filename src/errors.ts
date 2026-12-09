import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { captureMonitoringError } from './lib/monitoring.ts';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class ValidationError extends Error {}

export const notFound = (message: string): ApiError => new ApiError(404, 'not_found', message);

// Client-side framework errors arrive without a contract code — map them by status
export const FRAMEWORK_CODES: Record<number, string> = {
  400: 'validation_error',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  415: 'validation_error',
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof ValidationError) {
      reply.code(400).send({ code: 'validation_error', message: error.message });

      return;
    }

    if (error instanceof ApiError) {
      reply.code(error.status).send({ code: error.code, message: error.message });

      return;
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      request.log.warn({ err: error }, 'client error');
      reply.code(status).send({ code: FRAMEWORK_CODES[status] ?? 'error', message: error.message });

      return;
    }

    // Unhandled errors only: 4xx responses are normal API operation.
    // Details stay in the log, never in the response body
    request.log.error(error);
    reply.code(500).send({ code: 'internal_error', message: 'Внутренняя ошибка сервера' });
    // Capture only after the reply is out: a broken collector call can no
    // longer touch the client-visible contract
    captureMonitoringError(error, { url: request.url, method: request.method });
  });
}
