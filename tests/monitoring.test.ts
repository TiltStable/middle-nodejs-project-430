import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { initSpy, captureExceptionSpy } = vi.hoisted(() => ({
  initSpy: vi.fn<typeof Sentry.init>(),
  captureExceptionSpy: vi.fn<typeof Sentry.captureException>(),
}));

// The SDK module is mocked so no real transport is created in tests
vi.mock('@sentry/node', () => ({
  init: initSpy,
  captureException: captureExceptionSpy,
}));

import * as Sentry from '@sentry/node';
import type { ErrorEvent, EventHint } from '@sentry/node';

import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/index.ts';
import { captureMonitoringError, initMonitoring } from '../src/lib/monitoring.ts';
import { createStaticDirFixture, type StaticDirFixture } from './helpers.ts';

if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL is not set: the monitoring integration tests need PostgreSQL (see README)',
  );
}

const db: Db = createDb(process.env.DATABASE_URL);
let staticDir: StaticDirFixture;

beforeEach(() => {
  staticDir = createStaticDirFixture();
  delete process.env.MONITORING_DSN;
  // Reset the module-level enabled flag between tests
  initMonitoring();
  initSpy.mockClear();
  captureExceptionSpy.mockClear();
});

afterEach(() => {
  staticDir.cleanup();
  vi.unstubAllEnvs();
});

function getBeforeSend(): (
  event: ErrorEvent,
  hint: EventHint,
) => ErrorEvent | null | PromiseLike<ErrorEvent | null> {
  expect(initSpy).toHaveBeenCalled();
  const options = initSpy.mock.calls[0]?.[0];
  if (!options?.beforeSend) {
    throw new Error('init was called without beforeSend');
  }

  return options.beforeSend;
}

describe('initMonitoring', () => {
  it('stays off and skips SDK init without a DSN', () => {
    expect(initMonitoring()).toBe(false);
    expect(initSpy).not.toHaveBeenCalled();
  });

  it('initializes the SDK with a DSN and tracing disabled', () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(initSpy.mock.calls[0]?.[0]).toEqual({
      dsn: 'https://probe@collector.example/1',
      tracesSampleRate: 0,
      beforeSend: expect.any(Function),
    });
  });

  it('turns off when the DSN disappears between calls', () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);
    expect(initMonitoring()).toBe(false);
    expect(initSpy).toHaveBeenCalledTimes(1);
  });

  it('initializes with the trimmed DSN so SDK parsing cannot silently fail', () => {
    expect(initMonitoring(' https://probe@collector.example/1 ')).toBe(true);
    expect(initSpy.mock.calls[0]?.[0]).toEqual({
      dsn: 'https://probe@collector.example/1',
      tracesSampleRate: 0,
      beforeSend: expect.any(Function),
    });
  });

  it('stays off with a malformed DSN instead of silently dropping events', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(initMonitoring('not-a-valid-dsn')).toBe(false);
      expect(initSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0]?.[0])).toContain('MONITORING_DSN');
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('beforeSend filtering', () => {
  it('drops the request body so document numbers never reach the collector', () => {
    initMonitoring('https://probe@collector.example/1');
    const beforeSend = getBeforeSend();

    const event = {
      type: undefined,
      request: {
        url: 'https://app.example/api/bookings',
        method: 'POST',
        data: {
          contact: { email: 'ivan@example.com', phone: '+79991234567' },
          passengers: [
            {
              firstName: 'Иван',
              lastName: 'Петров',
              dateOfBirth: '1990-05-20',
              documentNumber: '4509 123456',
            },
          ],
        },
      },
    } as unknown as ErrorEvent;

    const sent = beforeSend(event, {}) as unknown as {
      request?: { url: string; method: string };
      exception?: { values?: { value?: string }[] };
      extra?: Record<string, string>;
    };

    expect(sent.request).toEqual({
      url: 'https://app.example/api/bookings',
      method: 'POST',
    });
  });

  it('redacts connection strings inside exception messages', () => {
    initMonitoring('https://probe@collector.example/1');
    const beforeSend = getBeforeSend();

    const event = {
      exception: {
        values: [
          {
            value: 'password authentication failed for postgres://db.example:5432/flight_booking',
          },
          { value: 'plain runtime failure' },
        ],
      },
    } as unknown as ErrorEvent;

    const sent = beforeSend(event, {}) as unknown as {
      request?: { url: string; method: string };
      exception?: { values?: { value?: string }[] };
      extra?: Record<string, string>;
    };

    expect(sent.exception?.values?.[0]?.value).toBe(
      'password authentication failed for [redacted]',
    );
    expect(sent.exception?.values?.[1]?.value).toBe('plain runtime failure');
  });

  it('redacts connection strings inside extra payloads', () => {
    initMonitoring('https://probe@collector.example/1');
    const beforeSend = getBeforeSend();

    const event = {
      extra: {
        note: 'postgres://db.example:5432/flight_booking',
        notePlain: 'no secrets here',
      },
    } as unknown as ErrorEvent;

    const sent = beforeSend(event, {}) as unknown as {
      request?: { url: string; method: string };
      exception?: { values?: { value?: string }[] };
      extra?: Record<string, string>;
    };

    expect(sent.extra?.note).toBe('[redacted]');
    expect(sent.extra?.notePlain).toBe('no secrets here');
  });
});

describe('captureMonitoringError', () => {
  it('does nothing while monitoring is off', () => {
    captureMonitoringError(new Error('boom'));
    expect(captureExceptionSpy).not.toHaveBeenCalled();
  });

  it('captures the error with request url and method when enabled', async () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);

    captureMonitoringError(new Error('boom'), { url: '/boom', method: 'GET' });

    expect(captureExceptionSpy).toHaveBeenCalledTimes(1);
    const [captured, hint] = captureExceptionSpy.mock.calls[0] ?? [];
    expect(captured).toBeInstanceOf(Error);
    expect((captured as Error).message).toBe('boom');
    expect(hint).toEqual({
      contexts: { request: { url: '/boom', method: 'GET' } },
    });
  });
});

describe('error handler integration', () => {
  it('captures unhandled route errors through the 500 branch', async () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);
    const app = createApp({ publicDir: staticDir.dir, logger: false });
    app.get('/boom', async () => {
      throw new Error('unhandled boom');
    });

    const response = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.json().code).toBe('internal_error');
    expect(captureExceptionSpy).toHaveBeenCalledTimes(1);
    const [captured, hint] = captureExceptionSpy.mock.calls[0] ?? [];
    expect((captured as Error).message).toBe('unhandled boom');
    expect(hint).toEqual({
      contexts: { request: { url: '/boom', method: 'GET' } },
    });
  });

  it('does not capture client errors: 400 and 404 stay out of the collector', async () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);
    const app = createApp({ publicDir: staticDir.dir, db, logger: false });
    app.get('/boom', async () => {
      throw new Error('unhandled boom');
    });

    const badRequest = await app.inject({
      method: 'GET',
      url: '/api/flights?origin=MOW&destination=LED',
    });
    const notFound = await app.inject({
      method: 'GET',
      url: '/api/bookings/ZZZZZZ?lastName=x',
    });
    const unhandled = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();

    expect(badRequest.statusCode).toBe(400);
    expect(notFound.statusCode).toBe(404);
    expect(unhandled.statusCode).toBe(500);
    expect(captureExceptionSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the canonical 500 body even when the collector call throws', async () => {
    expect(initMonitoring('https://probe@collector.example/1')).toBe(true);
    captureExceptionSpy.mockImplementation(() => {
      throw new Error('collector exploded');
    });

    try {
      const app = createApp({ publicDir: staticDir.dir, logger: false });
      app.get('/boom', async () => {
        throw new Error('unhandled boom');
      });

      const response = await app.inject({ method: 'GET', url: '/boom' });
      await app.close();

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        code: 'internal_error',
        message: 'Внутренняя ошибка сервера',
      });
    } finally {
      captureExceptionSpy.mockReset();
    }
  });
});
