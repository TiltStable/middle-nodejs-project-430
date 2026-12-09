import * as Sentry from '@sentry/node';
import type { ErrorEvent } from '@sentry/node';

const CONNECTION_STRING_PATTERN = /postgres(ql)?:\/\/[^\s'"`]+/gi;
const REDACTED = '[redacted]';

// Request bodies carry passenger document numbers, and database errors may
// embed connection strings — both are stripped before an event is sent
function stripSensitive(event: ErrorEvent): ErrorEvent {
  if (event.request?.data !== undefined) {
    delete event.request.data;
  }

  for (const exception of event.exception?.values ?? []) {
    if (typeof exception.value === 'string') {
      exception.value = exception.value.replace(CONNECTION_STRING_PATTERN, REDACTED);
    }
  }

  const extra = event.extra ?? {};
  for (const key of Object.keys(extra)) {
    const value = extra[key];
    if (typeof value === 'string') {
      extra[key] = value.replace(CONNECTION_STRING_PATTERN, REDACTED);
    }
  }
  // ErrorEvent narrows the SDK type: a malformed event never occurs in practice

  return event;
}

let enabled = false;

// The collector contract is https with a numeric project id (Bugsink, Sentry
// SaaS) — deliberately stricter than the SDK parser: an http:// or
// path-prefixed collector fails loudly here instead of mis-delivering events
const DSN_PATTERN = /^https:\/\/[^@\s]+@[\w.-]+(:\d+)?\/\d+$/;

export function initMonitoring(dsn: string | undefined = process.env.MONITORING_DSN): boolean {
  enabled = false;
  if (!dsn) {
    return false;
  }

  // The SDK would silently reject an untrimmed DSN — validate and initialize
  // on the same value so a malformed one always fails loudly instead of
  // leaving monitoring "on" while every event is dropped
  const normalized = dsn.trim();
  if (!DSN_PATTERN.test(normalized)) {
    console.error('MONITORING_DSN is malformed, monitoring stays off');
    return false;
  }

  Sentry.init({ dsn: normalized, tracesSampleRate: 0, beforeSend: stripSensitive });
  enabled = true;
  return true;
}

export function captureMonitoringError(
  error: unknown,
  request?: { url: string; method: string },
): void {
  if (!enabled) {
    return;
  }

  // Only url and method travel with the event: request bodies carry document
  // numbers and must never reach the collector
  const hint = request
    ? { contexts: { request: { url: request.url, method: request.method } } }
    : {};
  Sentry.captureException(error, hint);
}
