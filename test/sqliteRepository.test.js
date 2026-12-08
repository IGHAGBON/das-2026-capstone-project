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
