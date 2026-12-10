import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { SQLiteRepository } from '../src/repositories/sqlite.js';

it('persists repository records and enforces the ticket sold limit', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ticketing-repository-'));
  const databasePath = join(directory, 'test.sqlite');
  let database = createDatabase(databasePath);
  let databaseIsOpen = true;
  t.after(async () => {
    if (databaseIsOpen) database.close();
    await rm(directory, { recursive: true, force: true });
  });

  const repository = new SQLiteRepository(database);
  const organizer = {
    id: 'organizer-1',
    name: 'Demo Organizer',
    email: 'organizer@example.test',
    passwordHash: 'test-hash',
    role: 'organizer',
  };
  await repository.createUser(organizer);
  assert.deepEqual(await repository.getUserByEmail(organizer.email), organizer);

  const event = {
    id: 'event-1',
    organizerId: 'organizer-1',
    title: 'Persisted Event',
    city: 'Lagos',
    venue: 'Hall',
    startsAt: '2027-12-05T17:00:00.000Z',
    status: 'published',
    tierIds: [],
  };
  await repository.createEvent(event);
  const tier = {
    id: 'tier-1',
    eventId: event.id,
    name: 'General',
    priceCents: 1200,
    capacity: 2,
    sold: 0,
  };
  await repository.createTier(tier);

  assert.throws(() => database.prepare(
    'UPDATE ticket_tiers SET sold = ? WHERE id = ?',
  ).run(3, tier.id));

  database.close();
  databaseIsOpen = false;
  database = createDatabase(databasePath);
  databaseIsOpen = true;
  const reopenedRepository = new SQLiteRepository(database);
  assert.deepEqual(await reopenedRepository.getEvent(event.id), { ...event, tierIds: [tier.id] });
  assert.deepEqual(await reopenedRepository.getTier(tier.id), tier);
});

it('holds waitlist offers in SQLite, preserves FIFO order and expires pending holds atomically', async (t) => {
  const database = createDatabase(':memory:');
  t.after(() => database.close());
  const repository = new SQLiteRepository(database);
  const event = {
    id: 'waitlist-event',
    organizerId: 'waitlist-organizer',
    title: 'Waitlist Event',
    city: 'Lagos',
    venue: '',
    startsAt: '2027-02-01T00:00:00.000Z',
    status: 'published',
    tierIds: [],
  };
  await repository.createEvent(event);
  const tier = {
    id: 'waitlist-tier',
    eventId: event.id,
    name: 'General',
    priceCents: 5000,
    capacity: 1,
    sold: 0,
  };
  await repository.createTier(tier);
  assert.equal(await repository.reserveSeats(tier.id, 1), true);

  const first = {
    id: 'z-first',
    tierId: tier.id,
    userId: 'waiter-a',
    quantity: 1,
    status: 'queued',
    createdAt: '2027-01-01T00:00:00.000Z',
    offerExpiresAt: null,
  };
  const second = { ...first, id: 'a-second', userId: 'waiter-b' };
  assert.equal((await repository.joinWaitlist(first)).status, 'joined');
  assert.equal((await repository.joinWaitlist(second)).status, 'joined');
  assert.equal((await repository.joinWaitlist({ ...first, id: 'duplicate' })).status, 'already_on_waitlist');

  assert.equal(await repository.releaseSeats(tier.id, 1), true);
  const firstOffer = await repository.offerNextWaitlistEntry(tier.id, '2027-01-01T00:05:00.000Z');
  assert.equal(firstOffer.id, first.id);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
  assert.equal((await repository.expireWaitlistOffer(first.id, '2027-01-01T00:05:00.000Z')).status, 'expired');
  assert.equal((await repository.getTier(tier.id)).sold, 0);

  const secondOffer = await repository.offerNextWaitlistEntry(tier.id, '2027-01-01T00:06:00.000Z');
  assert.equal(secondOffer.id, second.id);
  const booking = {
    id: 'accepted-booking',
    reference: 'ACCEPTED1',
    userId: second.userId,
    tierId: tier.id,
    quantity: 1,
    amountCents: 5000,
    status: 'pending',
    createdAt: '2027-01-01T00:00:00.000Z',
  };
  const accepted = await repository.acceptWaitlistOffer(
    second.id,
    second.userId,
    booking,
    '2027-01-01T00:01:00.000Z',
  );
  assert.equal(accepted.status, 'accepted');
  assert.equal((await repository.getTier(tier.id)).sold, 1);
  assert.equal((await repository.listExpiredPendingBookings('2027-01-01T00:10:00.000Z')).length, 1);
  assert.equal(await repository.expirePendingBooking(
    booking.reference,
    '2027-01-01T00:10:00.000Z',
    '2027-01-01T00:11:00.000Z',
  ), true);
  const expiredBooking = await repository.getBookingByReference(booking.reference);
  assert.equal(expiredBooking.status, 'cancelled');
  assert.equal(expiredBooking.expiredAt, '2027-01-01T00:11:00.000Z');
});
