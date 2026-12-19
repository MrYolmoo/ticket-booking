import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { holdTickets } from '../src/booking/hold.js';
import { payBooking } from '../src/booking/pay.js';
import { expireHolds, startSweeper } from '../src/booking/sweeper.js';
import { createSimulatedProvider } from '../src/payments/provider.js';
import {
  createTestConcert,
  createTestDb,
  findShortchangedBookings,
  resetDatabase,
} from './database.js';

const db = createTestDb();
let eventId: number;

beforeEach(async () => {
  await resetDatabase(db);
  eventId = await createTestConcert(db, { GA: 300 });
});
afterAll(() => db.destroy());

const hold = (holdTtlSeconds: number) =>
  holdTickets(db, {
    userId: 'aiko',
    request: { eventId, items: [{ tier: 'GA', quantity: 2 }] },
    holdTtlSeconds,
    idempotencyKey: randomUUID(),
  });

const bookingStatus = async (id: string) =>
  (await db.selectFrom('bookings').select('status').where('id', '=', id).executeTakeFirstOrThrow())
    .status;

const countTickets = async (status: 'AVAILABLE' | 'HELD' | 'SOLD') =>
  (await db.selectFrom('tickets').select('id').where('status', '=', status).execute()).length;

it('releases expired holds and leaves active ones alone', async () => {
  const expired = await hold(0);
  const active = await hold(600);

  expect(await expireHolds(db)).toBe(1);

  expect(await bookingStatus(expired)).toBe('EXPIRED');
  expect(await bookingStatus(active)).toBe('PENDING');
  expect(await countTickets('HELD')).toBe(2);
});

it('lets several instances sweep at once without expiring a booking twice', async () => {
  await Promise.all(Array.from({ length: 120 }, () => hold(0)));

  const counts = await Promise.all(Array.from({ length: 5 }, () => expireHolds(db)));

  expect(counts.reduce((sum, count) => sum + count, 0)).toBe(120);
  expect(await countTickets('AVAILABLE')).toBe(300);
});

it('gives each booking one outcome when payment races the sweeper', async () => {
  const bookingIds = await Promise.all(Array.from({ length: 100 }, () => hold(0.3)));

  // Payments finish on both sides of the expiry while a sweeper runs constantly.
  const stopSweeper = startSweeper({
    db,
    intervalMs: 1,
    onExpired: () => undefined,
    onError: (error) => {
      throw error;
    },
  });
  const results = await Promise.allSettled(
    bookingIds.map(async (bookingId, i) => {
      await sleep(i);
      const payments = createSimulatedProvider({ latencyMs: i * 4 });
      await payBooking(db, payments, { bookingId, userId: 'aiko', simulateOutcome: 'success' });
    }),
  );
  await expireHolds(db);
  await stopSweeper();

  const bookings = await db
    .selectFrom('bookings')
    .leftJoin('payments', 'payments.booking_id', 'bookings.id')
    .select(['bookings.status as booking', 'payments.status as payment'])
    .execute();
  const count = (booking: string, payment: string | null) =>
    bookings.filter((row) => row.booking === booking && row.payment === payment).length;

  const sold = count('CONFIRMED', 'SUCCEEDED');
  const refunded = count('EXPIRED', 'REFUND_REQUIRED');
  const neverCharged = count('EXPIRED', null);

  // Both sides must win sometimes, or this test is not exercising the race.
  expect(sold).toBeGreaterThan(0);
  expect(refunded).toBeGreaterThan(0);
  // Every booking is in exactly one of the consistent outcomes.
  expect(sold + refunded + neverCharged).toBe(100);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(sold);

  expect(await countTickets('SOLD')).toBe(sold * 2);
  expect(await countTickets('AVAILABLE')).toBe(300 - sold * 2);
  expect(await findShortchangedBookings(db)).toEqual([]);
});
