import { randomUUID } from 'node:crypto';
import type { CreateBookingRequest } from '@ticket-booking/shared';
import { sql, type Kysely } from 'kysely';
import type { DB } from '../db/types.js';
import { AppError } from '../http/errors.js';
import { claimIdempotencyKey } from './idempotency.js';

export interface HoldInput {
  userId: string;
  request: CreateBookingRequest;
  holdTtlSeconds: number;
  /** Retries that reuse this key get the original booking instead of a second one. */
  idempotencyKey: string;
}

/**
 * Reserves tickets for a user and returns the booking's id.
 *
 * Everything runs in one transaction, so a booking gets every ticket it asked
 * for or none: if any tier is short, the thrown error rolls back the booking
 * and the tickets already claimed from other tiers.
 */
export async function holdTickets(
  db: Kysely<DB>,
  { userId, request, holdTtlSeconds, idempotencyKey }: HoldInput,
): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const bookingId = randomUUID();
    const existingBookingId = await claimIdempotencyKey(trx, {
      userId,
      key: idempotencyKey,
      request,
      bookingId,
    });
    if (existingBookingId) return existingBookingId;

    const tiers = await trx
      .selectFrom('ticket_tiers')
      .select(['id', 'code', 'name', 'price_cents'])
      .where('event_id', '=', request.eventId)
      .execute();

    // Prices come from the database; the client only chooses tiers and quantities.
    const lines = request.items.map((item) => {
      const tier = tiers.find((candidate) => candidate.code === item.tier);
      if (!tier) throw new AppError('NOT_FOUND', `Tier ${item.tier} not found for this event`);
      return { tier, quantity: item.quantity };
    });

    const totalCents = lines.reduce((sum, line) => sum + line.tier.price_cents * line.quantity, 0);

    // Inserted before claiming tickets because tickets.booking_id references it.
    await trx
      .insertInto('bookings')
      .values({
        id: bookingId,
        user_id: userId,
        event_id: request.eventId,
        total_cents: totalCents,
        // The database clock, so API servers with skewed clocks agree on expiry.
        hold_expires_at: sql<Date>`now() + make_interval(secs => ${holdTtlSeconds})`,
      })
      .execute();

    // This is what prevents double-booking.
    //
    // FOR UPDATE locks the selected rows until this transaction ends. Without it,
    // two buyers could both read the same ticket as AVAILABLE and both claim it.
    //
    // SKIP LOCKED passes over rows another buyer has locked and takes the next
    // free ones. Without it, everyone would queue for the same lowest-id tickets.
    // Never waiting for a ticket also means two bookings cannot deadlock over them.
    //
    // If another buyer commits just before we lock a row, Postgres re-checks the
    // WHERE clause against the new version, so a ticket they took is not returned.
    //
    // Trade-off: tickets locked by a transaction that later rolls back look taken,
    // so a buyer may occasionally be told a tier is short when it is not. Retrying
    // works, and the error is always on the safe side: never an oversell.
    for (const { tier, quantity } of lines) {
      const free = await trx
        .selectFrom('tickets')
        .select('id')
        .where('tier_id', '=', tier.id)
        .where('status', '=', 'AVAILABLE')
        .orderBy('id')
        .limit(quantity)
        .forUpdate()
        .skipLocked()
        .execute();

      if (free.length < quantity) {
        throw new AppError('INSUFFICIENT_INVENTORY', `Not enough ${tier.name} tickets available`);
      }

      await trx
        .updateTable('tickets')
        .set({ booking_id: bookingId, status: 'HELD' })
        .where(
          'id',
          'in',
          free.map(({ id }) => id),
        )
        .execute();

      await trx
        .insertInto('booking_items')
        .values({
          booking_id: bookingId,
          tier_id: tier.id,
          quantity,
          unit_price_cents: tier.price_cents,
        })
        .execute();
    }

    return bookingId;
  });
}
