import { ValidationError } from '../errors.ts';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function requireString(value: unknown, name: string): string {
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

export function requireDateString(value: unknown, name: string): string {
  const date = requireString(value, name);
  if (!DATE_PATTERN.test(date)) {
    throw new ValidationError(`Parameter "${name}" must be YYYY-MM-DD, got "${date}"`);
  }

  const [year, month, day] = date.split('-').map(Number);
  const roundTrip = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  if (roundTrip !== date) {
    throw new ValidationError(`Parameter "${name}" must be a real calendar date, got "${date}"`);
  }

  return date;
}
