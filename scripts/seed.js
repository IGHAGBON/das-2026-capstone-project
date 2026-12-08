import { createDatabase } from '../src/db/connection.js';

const database = createDatabase();
const statements = [
  database.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'),
  database.prepare(`
    INSERT OR IGNORE INTO events (
      id, organizer_id, title, city, venue, starts_at, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `),
  database.prepare(`
    INSERT OR IGNORE INTO ticket_tiers (
      id, event_id, name, price_cents, capacity, sold
    ) VALUES (?, ?, ?, ?, ?, ?)
  `),
];

try {
  database.exec('BEGIN');
  statements[0].run('seed-organizer');
  statements[1].run(
    'seed-event',
    'seed-organizer',
    'Lagos Tech Meetup',
    'Lagos',
    'Yaba Hub',
    '2027-12-05T17:00:00.000Z',
    'published',
  );
  statements[2].run('seed-tier', 'seed-event', 'General', 500000, 100, 0);
  database.exec('COMMIT');
  console.log('Sample event and ticket tier are ready.');
} catch (error) {
  database.exec('ROLLBACK');
  throw error;
} finally {
  database.close();
}
