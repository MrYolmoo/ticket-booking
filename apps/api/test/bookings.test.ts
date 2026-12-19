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
    headers: { 'x-user-id': 'aiko', ...headers },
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
