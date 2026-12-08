import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createClock } from '../src/lib/clock.js';
import { DomainError } from '../src/domain/errors.js';
import { createDatabase } from '../src/db/connection.js';
import { MemoryRepository } from '../src/repositories/memory.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';
import { createBookingService, BOOKING_HOLD_MS } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';

const START = Date.parse('2027-01-01T00:00:00.000Z');
const EVENT_START = '2027-02-01T00:00:00.000Z';

function fixture({ holdMs = BOOKING_HOLD_MS, offerMs = 60_000 } = {}) {
  const repository = new MemoryRepository();
  const clock = createClock(START);
  const seatService = createSeatService(repository);
  const waitlistService = createWaitlistService(repository, {
    seatService,
    clock,
    offerTimeMs: offerMs,
  });
  const refunds = [];
  const paymentGateway = {
    charge: async () => ({ success: true }),
    refund: async (request) => {
      refunds.push(request);
      return { success: true };
    },
  };
  const bookingService = createBookingService(repository, paymentGateway, {
    clock,
    bookingHoldMs: holdMs,
    seatService,
    waitlistService,
  });
  const eventService = createEventService(repository);

  async function createTier(capacity = 1) {
    const event = await eventService.createEvent({
      title: 'Build 8 Event',
      city: 'Lagos',
      startsAt: EVENT_START,
    }, 'organizer');
    const tier = await eventService.addTier(event.id, {
      name: 'General',
      priceCents: 101,
      capacity,
    }, 'organizer');
    await eventService.publishEvent(event.id, 'organizer');
    return tier;
  }

  return {
    repository,
    clock,
    seatService,
    waitlistService,
    bookingService,
    refunds,
    createTier,
  };
}

function hasCode(code) {
  return (error) => error instanceof DomainError && error.code === code;
}

it('refunds a paid booking once and releases its seats once when cancellation is repeated', async () => {
  const { bookingService, repository, refunds, createTier } = fixture();
  const tier = await createTier(2);
  const booking = await bookingService.bookTickets({ tierId: tier.id, quantity: 2 }, 'attendee');
  await bookingService.payBooking(booking.reference, 'attendee');

  const cancelled = await bookingService.cancelBooking(booking.reference, 'attendee');
  assert.equal(cancelled.status, 'refunded');
  assert.equal(cancelled.refundAmountCents, 202);
  assert.deepEqual(refunds, [{ amountCents: 202, reference: booking.reference }]);
  assert.equal((await repository.getTier(tier.id)).sold, 0);

  await assert.rejects(() => bookingService.cancelBooking(booking.reference, 'attendee'), hasCode('INVALID_TRANSITION'));
  assert.equal((await repository.getTier(tier.id)).sold, 0);
  assert.equal(refunds.length, 1);
});

it('uses SQLite compare-and-set so concurrent cancellations release seats only once', async (t) => {
  const database = createDatabase(':memory:');
  t.after(() => database.close());
  const repository = new SQLiteRepository(database);
  const clock = createClock(START);
  const seatService = createSeatService(repository);
  const waitlistService = createWaitlistService(repository, { seatService, clock });
  let refundCalls = 0;
  const bookingService = createBookingService(repository, {
    charge: async () => ({ success: true }),
    refund: async () => {
      refundCalls += 1;
      return { success: true };
    },
  }, { clock, seatService, waitlistService });
  const eventService = createEventService(repository);
  const event = await eventService.createEvent({
    title: 'Concurrent cancellation',
    city: 'Lagos',
    startsAt: EVENT_START,
  }, 'organizer');
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceCents: 5000,
    capacity: 1,
  }, 'organizer');
  await eventService.publishEvent(event.id, 'organizer');
  const booking = await bookingService.bookTickets({ tierId: tier.id, quantity: 1 }, 'attendee');
  await bookingService.payBooking(booking.reference, 'attendee');

  const outcomes = await Promise.allSettled([
    bookingService.cancelBooking(booking.reference, 'attendee'),
    bookingService.cancelBooking(booking.reference, 'attendee'),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(
    (outcome) => outcome.status === 'rejected' && outcome.reason.code === 'INVALID_TRANSITION',
  ).length, 1);
  assert.equal(refundCalls, 1);
  assert.equal((await repository.getTier(tier.id)).sold, 0);
});

it('holds freed seats for the first waitlisted attendee and passes an expired offer on', async () => {
  const { bookingService, clock, createTier, repository, waitlistService, seatService } = fixture();
  const tier = await createTier();
  await assert.rejects(
    () => waitlistService.joinWaitlist({ tierId: tier.id }, 'attendee-a'),
    hasCode('NOT_SOLD_OUT'),
  );
  const occupyingBooking = await bookingService.bookTickets({ tierId: tier.id, quantity: 1 }, 'occupant');
  const first = await waitlistService.joinWaitlist({ tierId: tier.id }, 'attendee-a');
  const second = await waitlistService.joinWaitlist({ tierId: tier.id }, 'attendee-b');
  const third = await waitlistService.joinWaitlist({ tierId: tier.id }, 'attendee-c');
  await assert.rejects(
    () => waitlistService.joinWaitlist({ tierId: tier.id }, 'attendee-a'),
    hasCode('ALREADY_ON_WAITLIST'),
  );

  await bookingService.cancelBooking(occupyingBooking.reference, 'occupant');
  assert.equal((await repository.getTier(tier.id)).sold, 1, 'the offer reserves the released seat');
  assert.equal((await repository.getWaitlistEntry(first.id)).status, 'offered');
  assert.equal((await repository.getWaitlistEntry(second.id)).status, 'queued');
  assert.equal((await repository.getWaitlistEntry(third.id)).status, 'queued');

  const maintenance = createMaintenanceJob({
    repository,
    seatService,
    waitlistService,
    clock,
    bookingHoldMs: BOOKING_HOLD_MS,
  });
  clock.advance(60_001);
  const result = await maintenance();
  assert.equal(result.expiredOffers, 1);
  assert.equal((await repository.getWaitlistEntry(first.id)).status, 'expired');
  assert.equal((await repository.getWaitlistEntry(second.id)).status, 'offered');
  assert.equal((await repository.getTier(tier.id)).sold, 1);

  await assert.rejects(() => waitlistService.acceptOffer(first.id, 'attendee-a'), hasCode('OFFER_EXPIRED'));
  const acceptedBooking = await waitlistService.acceptOffer(second.id, 'attendee-b');
  assert.equal(acceptedBooking.status, 'pending');
  assert.equal(acceptedBooking.quantity, 1);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
  assert.equal((await repository.getWaitlistEntry(third.id)).status, 'queued');
});

it('expires old unpaid bookings once, releases their seats and offers them to the waitlist', async () => {
  const { bookingService, clock, createTier, repository, waitlistService, seatService } = fixture({ holdMs: 60_000 });
  const tier = await createTier();
  const booking = await bookingService.bookTickets({ tierId: tier.id, quantity: 1 }, 'late-attendee');
  const entry = await waitlistService.joinWaitlist({ tierId: tier.id }, 'waiting-attendee');
  const maintenance = createMaintenanceJob({
    repository,
    seatService,
    waitlistService,
    clock,
    bookingHoldMs: 60_000,
  });

  clock.advance(60_001);
  const firstRun = await maintenance();
  assert.equal(firstRun.cancelledBookings, 1);
  assert.equal((await repository.getBookingByReference(booking.reference)).status, 'cancelled');
  assert.equal((await repository.getBookingByReference(booking.reference)).expiredAt, new Date(clock.now()).toISOString());
  assert.equal((await repository.getWaitlistEntry(entry.id)).status, 'offered');
  assert.equal((await repository.getTier(tier.id)).sold, 1, 'the waitlist offer holds the released seat');

  await assert.rejects(
    () => bookingService.payBooking(booking.reference, 'late-attendee'),
    hasCode('BOOKING_EXPIRED'),
  );
  const secondRun = await maintenance();
  assert.equal(secondRun.cancelledBookings, 0);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
});
