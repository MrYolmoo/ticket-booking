import { EventDetailSchema, EventSummarySchema, TicketPageSchema } from '@ticket-booking/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createTestConcert, createTestDb, resetDatabase } from './database.js';

const db = createTestDb();
const app = buildApp({ db, holdTtlSeconds: 600 });
let eventId: number;

beforeEach(async () => {
  await resetDatabase(db);
  eventId = await createTestConcert(db, { VIP: 3, FRONT_ROW: 2 });
});

afterAll(async () => {
  await app.close();
  await db.destroy();
});

/** Takes one VIP ticket out of sale, as a booking would. */
async function holdOneVipTicket(): Promise<void> {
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
  await db
    .updateTable('tickets')
    .set({ status: 'HELD', booking_id: booking.id })
    .where('seat_label', '=', 'VIP-0001')
    .execute();
}

describe('GET /api/events', () => {
  it('lists events', async () => {
    const response = await app.inject('/api/events');

    expect(response.statusCode).toBe(200);
    expect(EventSummarySchema.array().parse(response.json())).toEqual([
      {
        id: eventId,
        name: 'Test Concert',
        venue: 'Test Venue',
        startsAt: '2030-01-01T20:00:00.000Z',
      },
    ]);
  });
});

describe('GET /api/events/:eventId', () => {
  it('returns tiers with price and remaining tickets, including sold-out tiers', async () => {
    await holdOneVipTicket();

    const response = await app.inject(`/api/events/${eventId}`);

    expect(response.headers['cache-control']).toContain('max-age=1');
    expect(EventDetailSchema.parse(response.json()).tiers).toEqual([
      { code: 'VIP', name: 'VIP', priceCents: 10000, available: 2 },
      { code: 'FRONT_ROW', name: 'Front Row', priceCents: 5000, available: 2 },
      { code: 'GA', name: 'General Admission', priceCents: 1000, available: 0 },
    ]);
  });

  it('returns 404 for an unknown event', async () => {
    expect((await app.inject('/api/events/999')).statusCode).toBe(404);
  });

  it.each(['abc', '0', '1.5', '99999999999'])('rejects the event id %s', async (id) => {
    expect((await app.inject(`/api/events/${id}`)).statusCode).toBe(400);
  });
});

describe('GET /api/events/:eventId/tickets', () => {
  const listTickets = async (query: string) =>
    TicketPageSchema.parse((await app.inject(`/api/events/${eventId}/tickets?${query}`)).json());

  it('lists only available tickets of the requested tier', async () => {
    await holdOneVipTicket();

    const page = await listTickets('tier=VIP');

    expect(page.tickets.map((ticket) => ticket.seatLabel)).toEqual(['VIP-0002', 'VIP-0003']);
    expect(page.nextAfter).toBeNull();
  });

  it('pages through every ticket exactly once', async () => {
    const first = await listTickets('tier=VIP&limit=2');
    const second = await listTickets(`tier=VIP&limit=2&after=${first.nextAfter}`);

    const labels = [...first.tickets, ...second.tickets].map((ticket) => ticket.seatLabel);
    expect(labels).toEqual(['VIP-0001', 'VIP-0002', 'VIP-0003']);
    expect(second.nextAfter).toBeNull();
  });

  it.each(['', 'tier=BALCONY', 'tier=VIP&limit=0', 'tier=VIP&limit=9999'])(
    'rejects the query "%s"',
    async (query) => {
      const response = await app.inject(`/api/events/${eventId}/tickets?${query}`);
      expect(response.statusCode).toBe(400);
    },
  );
});
