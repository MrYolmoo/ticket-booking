import { existsSync } from 'node:fs';
import path from 'node:path';
import { sql, type Kysely } from 'kysely';
import { createDb } from '../src/db/client.js';
import { createConcert } from '../src/db/concert.js';
import type { DB, TicketTierCode } from '../src/db/types.js';

const ENV_FILE = path.join(import.meta.dirname, '../../../.env');

/** Reads only TEST_DATABASE_URL, so tests can never fall back to the development database. */
export function testDatabaseUrl(): string {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env.');
  return url;
}

export function createTestDb(): Kysely<DB> {
  return createDb(testDatabaseUrl());
}

/** Empties every table, so each test starts from a known state. */
export async function resetDatabase(db: Kysely<DB>): Promise<void> {
  await sql`
    TRUNCATE events, ticket_tiers, tickets, bookings, booking_items, payments, idempotency_keys
    RESTART IDENTITY
  `.execute(db);
}

/** Creates a small concert. Tiers not listed get no tickets. */
export function createTestConcert(
  db: Kysely<DB>,
  quantities: Partial<Record<TicketTierCode, number>>,
): Promise<number> {
  return createConcert(db, {
    name: 'Test Concert',
    venue: 'Test Venue',
    startsAt: new Date('2030-01-01T20:00:00Z'),
    quantities: { VIP: 0, FRONT_ROW: 0, GA: 0, ...quantities },
  });
}
