import { createDb } from '../src/db/client.js';
import { migrateToLatest } from '../src/db/migrator.js';
import { testDatabaseUrl } from './database.js';

/** Migrates the test database once before any test file runs. */
export default async function setup(): Promise<void> {
  const db = createDb(testDatabaseUrl());
  try {
    await migrateToLatest(db);
  } finally {
    await db.destroy();
  }
}
