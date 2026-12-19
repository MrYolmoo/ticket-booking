import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestConcert, createTestDb, resetDatabase } from './database.js';

const db = createTestDb();
let bookingId: string;

beforeEach(async () => {
  await resetDatabase(db);
  const eventId = await createTestConcert(db, { VIP: 1 });
  const booking = await db
    .insertInto('bookings')
    .values({
      user_id: 'test-user',
      event_id: eventId,
      total_cents: 100_00,
      hold_expires_at: new Date('2030-01-01T00:00:00Z'),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  bookingId = booking.id;
});

afterAll(() => db.destroy());

// These write to the tables directly, bypassing the application, to prove the
// database protects inventory on its own.
describe('ticket integrity', () => {
  const INCONSISTENT = /tickets_status_matches_booking/;

  it('allows a ticket to be held, sold and released', async () => {
    const update = db.updateTable('tickets');

    await update.set({ status: 'HELD', booking_id: bookingId }).execute();
    await update.set({ status: 'SOLD' }).execute();
    await update.set({ status: 'AVAILABLE', booking_id: null }).execute();

    const ticket = await db.selectFrom('tickets').selectAll().executeTakeFirstOrThrow();
    expect(ticket).toMatchObject({ status: 'AVAILABLE', booking_id: null });
  });

  it.each(['HELD', 'SOLD'] as const)('rejects a %s ticket without a booking', async (status) => {
    await expect(db.updateTable('tickets').set({ status }).execute()).rejects.toThrow(INCONSISTENT);
  });

  it('rejects an available ticket that still has a booking', async () => {
    await expect(
      db.updateTable('tickets').set({ booking_id: bookingId }).execute(),
    ).rejects.toThrow(INCONSISTENT);
  });
});

it('rejects a second payment for the same booking', async () => {
  const pay = () => db.insertInto('payments').values({ booking_id: bookingId }).execute();

  await pay();
  await expect(pay()).rejects.toThrow(/payments_booking_id_key/);
});
