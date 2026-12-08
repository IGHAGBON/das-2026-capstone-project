import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const DATABASE_PATH = process.env.DATABASE_PATH
  ?? fileURLToPath(new URL('../../data/ticketing.sqlite', import.meta.url));

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export function createDatabase(databasePath = DATABASE_PATH) {
  const resolvedPath = databasePath === ':memory:' ? databasePath : resolve(databasePath);
  if (resolvedPath !== ':memory:') mkdirSync(dirname(resolvedPath), { recursive: true });

  const database = new DatabaseSync(resolvedPath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(SCHEMA);
  return database;
}
