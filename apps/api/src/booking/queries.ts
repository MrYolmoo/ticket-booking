import type { Booking } from '@ticket-booking/shared';
import type { Kysely } from 'kysely';
import type { DB } from '../db/types.js';

/** Returns undefined for another user's booking, so its existence is not revealed. */
export async function findBooking(
  db: Kysely<DB>,
  { bookingId, userId }: { bookingId: string; userId: string },
): Promise<Booking | undefined> {
  const booking = await db
    .selectFrom('bookings')
    .selectAll()
    .where('id', '=', bookingId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (!booking) return undefined;

  const items = await db
    .selectFrom('booking_items as item')
    .innerJoin('ticket_tiers as tier', 'tier.id', 'item.tier_id')
    .select(['tier.code as tier', 'item.quantity', 'item.unit_price_cents as unitPriceCents'])
    .where('item.booking_id', '=', bookingId)
    .orderBy('item.unit_price_cents', 'desc')
    .execute();

  const tickets = await db
    .selectFrom('tickets')
    .innerJoin('ticket_tiers as tier', 'tier.id', 'tickets.tier_id')
    .select(['tickets.id', 'tier.code as tier', 'tickets.seat_label as seatLabel'])
    .where('tickets.booking_id', '=', bookingId)
    .orderBy('tickets.id')
    .execute();

  return {
    id: booking.id,
    eventId: booking.event_id,
    status: booking.status,
    totalCents: booking.total_cents,
    holdExpiresAt: booking.hold_expires_at.toISOString(),
    items,
    tickets,
  };
}
