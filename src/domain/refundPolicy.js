import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, field) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(time)) throw new DomainError('VALIDATION', `${field} must be a valid date`);
  return time;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a non-negative whole number');
  }

  const timeRemaining = timestamp(startsAt, 'startsAt') - timestamp(now, 'now');
  if (timeRemaining <= 0) throw new DomainError('EVENT_STARTED', 'The event has already started');
  if (timeRemaining >= 7 * DAY_MS) return amountCents;
  if (timeRemaining >= 2 * DAY_MS) return Math.floor(amountCents * 0.5);
  return 0;
}
