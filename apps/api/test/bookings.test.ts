import { randomUUID } from 'node:crypto';
import { BookingSchema } from '@ticket-booking/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createTestConcert, createTestDb, resetDatabase } from './database.js';

const db = createTestDb();
const app = buildApp({ db, holdTtlSeconds: 600 });
let eventId: number;

beforeEach(async () => {
  await resetDatabase(db);
  eventId = await createTestConcert(db, { VIP: 2, GA: 20 });
});

afterAll(async () => {
  await app.close();
  await db.destroy();
});

function postBooking(items: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/bookings',
    headers: { 'x-user-id': 'aiko', 'idempotency-key': randomUUID(), ...headers },
    payload: { eventId, items },
  });
}

describe('POST /api/bookings', () => {
  it('holds tickets and returns the pending booking', async () => {
    const response = await postBooking([
      { tier: 'GA', quantity: 1 },
      { tier: 'VIP', quantity: 2 },
    ]);

    expect(response.statusCode).toBe(201);
    expect(BookingSchema.parse(response.json())).toMatchObject({
      eventId,
      status: 'PENDING',
      totalCents: 210_00,
      items: [
        { tier: 'VIP', quantity: 2, unitPriceCents: 100_00 },
        { tier: 'GA', quantity: 1, unitPriceCents: 10_00 },
      ],
      tickets: [{ seatLabel: 'VIP-0001' }, { seatLabel: 'VIP-0002' }, { seatLabel: 'GA-0001' }],
    });
  });

  it('returns 409 when a tier is short', async () => {
    const response = await postBooking([{ tier: 'VIP', quantity: 3 }]);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('INSUFFICIENT_INVENTORY');
  });

  it('rejects an unknown user', async () => {
    const response = await postBooking([{ tier: 'GA', quantity: 1 }], { 'x-user-id': 'mallory' });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('UNKNOWN_USER');
  });

  it.each([
    ['no items', []],
    ['zero tickets', [{ tier: 'GA', quantity: 0 }]],
    ['more than 10 tickets', [{ tier: 'GA', quantity: 11 }]],
    ['an unknown tier', [{ tier: 'BALCONY', quantity: 1 }]],
  ])('rejects %s', async (_name, items) => {
    const response = await postBooking(items);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('idempotency', () => {
  const KEY = { 'idempotency-key': 'checkout-1' };

  const countBookings = async () => (await db.selectFrom('bookings').select('id').execute()).length;

  it('creates one booking when the same request arrives 20 times at once', async () => {
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => postBooking([{ tier: 'GA', quantity: 1 }], KEY)),
    );

    expect(responses.map((response) => response.statusCode)).toEqual(Array(20).fill(201));
    expect(new Set(responses.map((response) => response.json().id)).size).toBe(1);
    expect(await countBookings()).toBe(1);
  });

  it('treats the same tiers in a different order as the same request', async () => {
    const vip = { tier: 'VIP', quantity: 1 };
    const ga = { tier: 'GA', quantity: 2 };

    const first = await postBooking([vip, ga], KEY);
    const second = await postBooking([ga, vip], KEY);

    expect(second.json()).toEqual(first.json());
  });

  it('rejects a key reused for a different request', async () => {
    await postBooking([{ tier: 'GA', quantity: 1 }], KEY);
    const response = await postBooking([{ tier: 'GA', quantity: 2 }], KEY);

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect(await countBookings()).toBe(1);
  });

  it('keeps the keys of different users separate', async () => {
    const aiko = await postBooking([{ tier: 'GA', quantity: 1 }], KEY);
    const liam = await postBooking([{ tier: 'GA', quantity: 1 }], { ...KEY, 'x-user-id': 'liam' });

    expect(liam.statusCode).toBe(201);
    expect(liam.json().id).not.toBe(aiko.json().id);
  });

  it('lets a buyer retry with the same key after a sold-out error', async () => {
    const order = [{ tier: 'VIP', quantity: 2 }];
    const other = await postBooking([{ tier: 'VIP', quantity: 1 }]);
    expect((await postBooking(order, KEY)).statusCode).toBe(409);

    await db
      .updateTable('tickets')
      .set({ status: 'AVAILABLE', booking_id: null })
      .where('booking_id', '=', other.json().id)
      .execute();

    expect((await postBooking(order, KEY)).statusCode).toBe(201);
  });

  it('requires a key', async () => {
    const response = await postBooking([{ tier: 'GA', quantity: 1 }], { 'idempotency-key': '' });

    expect(response.statusCode).toBe(400);
  });
});
