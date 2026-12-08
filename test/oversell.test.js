import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { DomainError } from '../src/domain/errors.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

it('allows exactly one of 50 concurrent requests to book the last seat', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-oversell-test-'));
  const database = createDatabase(join(directory, 'oversell.sqlite'));
  t.after(async () => {
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  const repository = new SQLiteRepository(database);
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, { charge: async () => ({ success: true }) });
  const event = await eventService.createEvent({
    title: 'Concurrency Test',
    city: 'Lagos',
    startsAt: '2027-12-05T17:00:00Z',
  }, 'test-organizer');
  const tier = await eventService.addTier(event.id, {
    name: 'Last Seat',
    priceCents: 1000,
    capacity: 1,
  }, 'test-organizer');
  await eventService.publishEvent(event.id, 'test-organizer');

  const outcomes = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
    try {
      await bookingService.bookTickets({ tierId: tier.id, quantity: 1 }, `attendee-${index}`);
      return 'succeeded';
    } catch (error) {
      if (error instanceof DomainError && error.code === 'SOLD_OUT') return 'SOLD_OUT';
      throw error;
    }
  }));

  assert.equal(outcomes.filter((outcome) => outcome === 'succeeded').length, 1);
  assert.equal(outcomes.filter((outcome) => outcome === 'SOLD_OUT').length, 49);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
});
