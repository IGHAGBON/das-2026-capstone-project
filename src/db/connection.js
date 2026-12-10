import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_PATH as CONFIG_DATABASE_PATH } from '../config.js';

export const DATABASE_PATH = process.env.DATABASE_PATH ?? CONFIG_DATABASE_PATH;

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

function migrateUsers(database) {
  const columns = new Set(database.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  if (!columns.has('name')) database.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  if (!columns.has('email')) database.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!columns.has('password_hash')) database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  if (!columns.has('role')) {
    database.exec(`
      ALTER TABLE users
      ADD COLUMN role TEXT CHECK (role IS NULL OR role IN ('attendee', 'organizer', 'staff'))
    `);
  }
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)');
}

function migrateBookings(database) {
  const columns = new Set(database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  if (!columns.has('expired_at')) database.exec('ALTER TABLE bookings ADD COLUMN expired_at TEXT');
  if (!columns.has('check_in_at')) database.exec('ALTER TABLE bookings ADD COLUMN check_in_at TEXT');
}

export function createDatabase(databasePath = DATABASE_PATH) {
  const resolvedPath = databasePath === ':memory:' ? databasePath : resolve(databasePath);
  if (resolvedPath !== ':memory:') mkdirSync(dirname(resolvedPath), { recursive: true });

  const database = new DatabaseSync(resolvedPath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(SCHEMA);
  migrateUsers(database);
  migrateBookings(database);
  return database;
}
