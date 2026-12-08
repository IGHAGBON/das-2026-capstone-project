import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2027-01-01T00:00:00.000Z');

describe('calculateRefund', () => {
  it('refunds 100% at exactly seven days before the event', () => {
    assert.equal(calculateRefund({ amountCents: 101, startsAt: now + 7 * DAY, now }), 101);
  });

  it('refunds 50% at six days and 23 hours', () => {
    assert.equal(calculateRefund({ amountCents: 101, startsAt: now + 7 * DAY - 60 * 60 * 1000, now }), 50);
  });

  it('refunds 50% at exactly two days before the event', () => {
    assert.equal(calculateRefund({ amountCents: 101, startsAt: now + 2 * DAY, now }), 50);
  });

  it('refunds nothing at one day and 23 hours before the event', () => {
    assert.equal(calculateRefund({ amountCents: 101, startsAt: now + 2 * DAY - 60 * 60 * 1000, now }), 0);
  });

  it('rejects cancellations after the event starts', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 101, startsAt: now, now: now + 1 }),
      { code: 'EVENT_STARTED' },
    );
  });
});
