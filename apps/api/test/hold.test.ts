import { randomUUID } from 'node:crypto';
import type { CreateBookingRequest } from '@ticket-booking/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { holdTickets } from '../src/booking/hold.js';
import {
  createTestConcert,
  createTestDb,
  findShortchangedBookings,
  resetDatabase,
} from './database.js';

const db = createTestDb();

beforeEach(() => resetDatabase(db));
afterAll(() => db.destroy());

function hold(eventId: number, items: CreateBookingRequest['items']): Promise<string> {
  return holdTickets(db, {
    userId: 'test-user',
    request: { eventId, items },
    holdTtlSeconds: 600,
    idempotencyKey: randomUUID(),
  });
}

/** Starts every hold at once, then sorts the outcomes into bookings and errors. */
async function race(holds: (() => Promise<string>)[]) {
  const results = await Promise.allSettled(holds.map((start) => start()));
  return {
    bookingIds: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
    errors: results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : [])),
  };
}

async function heldTickets() {
  return db
    .selectFrom('tickets')
    .select(['id', 'booking_id'])
    .where('status', '=', 'HELD')
    .execute();
}

describe('concurrent holds', () => {
  it('sells 50 tickets to exactly 50 of 200 simultaneous buyers', async () => {
    const eventId = await createTestConcert(db, { VIP: 50 });

    const { bookingIds, errors } = await race(
      Array.from({ length: 200 }, () => () => hold(eventId, [{ tier: 'VIP', quantity: 1 }])),
    );

    expect(bookingIds).toHaveLength(50);
    // Losing buyers must be told the tier is short, not hit a deadlock or a timeout.
    expect(errors).toHaveLength(150);
    for (const error of errors) expect(error).toMatchObject({ code: 'INSUFFICIENT_INVENTORY' });

    const owners = (await heldTickets()).map((ticket) => ticket.booking_id);
    expect(owners.toSorted()).toEqual(bookingIds.toSorted());
  });

  it('never gives a booking fewer tickets than it was promised', async () => {
    const eventId = await createTestConcert(db, { VIP: 40, GA: 60 });

    // Different sizes, with the tiers requested in both orders.
    const { bookingIds, errors } = await race(
      Array.from({ length: 150 }, (_, i) => () => {
        const vip = { tier: 'VIP' as const, quantity: 1 + (i % 2) };
        const ga = { tier: 'GA' as const, quantity: 1 + (i % 3) };
        return hold(eventId, i % 2 === 0 ? [vip, ga] : [ga, vip]);
      }),
    );

    expect(bookingIds.length).toBeGreaterThan(0);
    for (const error of errors) expect(error).toMatchObject({ code: 'INSUFFICIENT_INVENTORY' });
    expect(await findShortchangedBookings(db)).toEqual([]);
  });
});

describe('holdTickets', () => {
  it('records the booking with prices from the database', async () => {
    const eventId = await createTestConcert(db, { VIP: 5, GA: 5 });

    const bookingId = await hold(eventId, [
      { tier: 'GA', quantity: 3 },
      { tier: 'VIP', quantity: 2 },
    ]);

    const booking = await db.selectFrom('bookings').selectAll().executeTakeFirstOrThrow();
    expect(booking).toMatchObject({ id: bookingId, status: 'PENDING', total_cents: 230_00 });
    expect(booking.hold_expires_at.getTime() - booking.created_at.getTime()).toBe(600_000);
    expect(await heldTickets()).toHaveLength(5);
  });

  it('holds nothing when one of the tiers is short', async () => {
    const eventId = await createTestConcert(db, { VIP: 5, GA: 1 });

    await expect(
      hold(eventId, [
        { tier: 'VIP', quantity: 2 },
        { tier: 'GA', quantity: 2 },
      ]),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_INVENTORY',
      message: 'Not enough General Admission tickets available',
    });

    expect(await heldTickets()).toEqual([]);
    expect(await db.selectFrom('bookings').selectAll().execute()).toEqual([]);
  });

  it('rejects an unknown event', async () => {
    await expect(hold(999, [{ tier: 'VIP', quantity: 1 }])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
