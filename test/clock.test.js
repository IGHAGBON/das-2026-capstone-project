import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createClock, systemClock } from '../src/lib/clock.js';

it('provides a controllable clock without changing the system clock', () => {
  const clock = createClock('2027-01-01T00:00:00.000Z');
  assert.equal(clock.now(), Date.parse('2027-01-01T00:00:00.000Z'));
  clock.advance(1500);
  assert.equal(clock.now(), Date.parse('2027-01-01T00:00:01.500Z'));
  clock.set('2027-02-01T00:00:00.000Z');
  assert.equal(clock.now(), Date.parse('2027-02-01T00:00:00.000Z'));
  const before = Date.now();
  assert.ok(systemClock.now() >= before && systemClock.now() <= Date.now());
});
