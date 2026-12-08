import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DomainError } from '../src/domain/errors.js';
import { createDatabase } from '../src/db/connection.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

const directory = await mkdtemp(join(tmpdir(), 'ticketing-oversell-'));
const database = createDatabase(join(directory, 'oversell.sqlite'));

try {
  const repository = new SQLiteRepository(database);
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, { charge: async () => ({ success: true }) });

  const event = await eventService.createEvent({
    title: 'Last Seat Demo',
    city: 'Lagos',
    startsAt: '2027-12-05T17:00:00Z',
  }, 'demo-organizer');
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceCents: 500000,
    capacity: 50,
  }, 'demo-organizer');
  tier.sold = tier.capacity - 1;
  await repository.updateTier(tier);
  await eventService.publishEvent(event.id, 'demo-organizer');

  console.log(`Starting seats left: ${tier.capacity - tier.sold}`);

  const outcomes = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
    try {
      await bookingService.bookTickets({ tierId: tier.id, quantity: 1 }, `demo-attendee-${index}`);
      return 'succeeded';
    } catch (error) {
      if (error instanceof DomainError && error.code === 'SOLD_OUT') return 'sold out';
      throw error;
    }
  }));
  const succeeded = outcomes.filter((outcome) => outcome === 'succeeded').length;
  const finalTier = await repository.getTier(tier.id);

  console.log(`Bookings succeeded: ${succeeded} of 50`);
  console.log(`Seats sold: ${finalTier.sold}`);
} finally {
  database.close();
  await rm(directory, { recursive: true, force: true });
}
