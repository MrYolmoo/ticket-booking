import { randomUUID } from 'node:crypto';
import { BookingSchema } from '@ticket-booking/shared';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { holdTickets } from '../src/booking/hold.js';
import { payBooking } from '../src/booking/pay.js';
import type { PaymentProvider } from '../src/payments/provider.js';
import { buildTestApp } from './app.js';
import { createTestConcert, createTestDb, resetDatabase } from './database.js';

const db = createTestDb();
const app = buildTestApp(db);
let bookingId: string;

beforeEach(async () => {
  await resetDatabase(db);
  const eventId = await createTestConcert(db, { VIP: 2 });
  bookingId = await holdTickets(db, {
    userId: 'aiko',
    request: { eventId, items: [{ tier: 'VIP', quantity: 2 }] },
    holdTtlSeconds: 600,
    idempotencyKey: randomUUID(),
  });
});

afterAll(async () => {
  await app.close();
  await db.destroy();
});

function pay(simulateOutcome?: string, userId = 'aiko') {
  return app.inject({
    method: 'POST',
    url: `/api/bookings/${bookingId}/pay`,
    headers: { 'x-user-id': userId },
    ...(simulateOutcome && { payload: { simulateOutcome } }),
  });
}

const expireHold = () =>
  db
    .updateTable('bookings')
    .set({ hold_expires_at: sql<Date>`now() - interval '1 second'` })
    .execute();

/** Everything a payment can change, in one value. */
async function state() {
  const booking = await db.selectFrom('bookings').select('status').executeTakeFirstOrThrow();
  const payment = await db.selectFrom('payments').select('status').executeTakeFirst();
  const tickets = await db.selectFrom('tickets').select('status').execute();
  return {
    booking: booking.status,
    payment: payment?.status,
    tickets: tickets.map((ticket) => ticket.status),
  };
}

describe('POST /api/bookings/:bookingId/pay', () => {
  it('sells the tickets when payment succeeds', async () => {
    const response = await pay();

    expect(response.statusCode).toBe(200);
    expect(BookingSchema.parse(response.json()).status).toBe('CONFIRMED');
    expect(await state()).toEqual({
      booking: 'CONFIRMED',
      payment: 'SUCCEEDED',
      tickets: ['SOLD', 'SOLD'],
    });
  });

  it('puts the tickets back on sale when payment is declined', async () => {
    const response = await pay('decline');

    expect(response.statusCode).toBe(402);
    expect(response.json().error.code).toBe('PAYMENT_DECLINED');
    expect(await state()).toEqual({
      booking: 'FAILED',
      payment: 'FAILED',
      tickets: ['AVAILABLE', 'AVAILABLE'],
    });
  });

  it('gives the same result when pay is clicked 10 times at once', async () => {
    const responses = await Promise.all(Array.from({ length: 10 }, () => pay()));

    expect(responses.map((response) => response.statusCode)).toEqual(Array(10).fill(200));
    expect((await state()).booking).toBe('CONFIRMED');
  });

  it('refuses an expired hold without charging', async () => {
    await expireHold();

    const response = await pay();

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('HOLD_EXPIRED');
    expect((await state()).payment).toBeUndefined();
  });

  it('flags a refund when the hold expires while the payment is processing', async () => {
    const slowProvider: PaymentProvider = {
      async charge() {
        await expireHold();
        return { status: 'succeeded', reference: 'late' };
      },
    };

    await expect(
      payBooking(db, slowProvider, { bookingId, userId: 'aiko', simulateOutcome: 'success' }),
    ).rejects.toMatchObject({ code: 'HOLD_EXPIRED' });

    expect(await state()).toEqual({
      booking: 'EXPIRED',
      payment: 'REFUND_REQUIRED',
      tickets: ['AVAILABLE', 'AVAILABLE'],
    });
  });

  it('can be retried after the provider fails to answer', async () => {
    const brokenProvider: PaymentProvider = {
      charge: () => Promise.reject(new Error('timeout')),
    };
    await expect(
      payBooking(db, brokenProvider, { bookingId, userId: 'aiko', simulateOutcome: 'success' }),
    ).rejects.toThrow('timeout');

    expect((await pay()).statusCode).toBe(200);
  });

  it("hides another user's booking", async () => {
    expect((await pay(undefined, 'liam')).statusCode).toBe(404);
    expect((await state()).booking).toBe('PENDING');
  });
});

describe('GET /api/bookings/:bookingId', () => {
  const get = (userId: string) =>
    app.inject({ url: `/api/bookings/${bookingId}`, headers: { 'x-user-id': userId } });

  it('returns the booking to its owner only', async () => {
    expect(BookingSchema.parse((await get('aiko')).json()).id).toBe(bookingId);
    expect((await get('liam')).statusCode).toBe(404);
  });
});
