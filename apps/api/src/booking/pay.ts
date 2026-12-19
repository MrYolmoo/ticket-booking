import type { BookingStatus, PaymentOutcome } from '@ticket-booking/shared';
import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB } from '../db/types.js';
import { AppError } from '../http/errors.js';
import type { ChargeResult, PaymentProvider } from '../payments/provider.js';
import { releaseTickets } from './release.js';

export interface PayInput {
  bookingId: string;
  userId: string;
  simulateOutcome: PaymentOutcome;
}

/**
 * Charges for a held booking, then confirms it or releases its tickets.
 *
 * The provider is called between two short transactions, never inside one: a slow
 * provider must not keep database locks and connections tied up.
 *
 * Safe to repeat, including after a crash or at the same time. The booking id is
 * the provider's idempotency key, so the buyer is charged at most once.
 */
export async function payBooking(
  db: Kysely<DB>,
  provider: PaymentProvider,
  { bookingId, userId, simulateOutcome }: PayInput,
): Promise<void> {
  const start = await startPayment(db, { bookingId, userId });

  let { status } = start;
  if (status === 'PENDING') {
    const charge = await provider.charge({
      idempotencyKey: bookingId,
      amountCents: start.amountCents,
      simulateOutcome,
    });
    status = await settlePayment(db, bookingId, charge);
  }

  // Thrown only after settlement has committed: throwing inside its transaction
  // would roll back the released tickets and the refund flag.
  if (status === 'FAILED') {
    throw new AppError('PAYMENT_DECLINED', 'Payment was declined and the tickets were released');
  }
  if (status === 'EXPIRED') {
    throw new AppError('HOLD_EXPIRED', 'The hold expired before payment completed');
  }
}

/**
 * Locks the booking row. Payment and the expiry sweeper both lock it before
 * changing anything, so they take turns and only one can decide the outcome.
 */
function lockBooking(trx: Transaction<DB>, bookingId: string) {
  return trx
    .selectFrom('bookings')
    .select([
      'user_id',
      'status',
      'total_cents',
      sql<boolean>`hold_expires_at <= now()`.as('expired'),
    ])
    .where('id', '=', bookingId)
    .forUpdate()
    .executeTakeFirst();
}

async function startPayment(
  db: Kysely<DB>,
  { bookingId, userId }: { bookingId: string; userId: string },
): Promise<{ status: BookingStatus; amountCents: number }> {
  return db.transaction().execute(async (trx) => {
    const booking = await lockBooking(trx, bookingId);
    if (!booking || booking.user_id !== userId) {
      throw new AppError('NOT_FOUND', 'Booking not found');
    }

    const amountCents = booking.total_cents;
    if (booking.status !== 'PENDING') return { status: booking.status, amountCents };
    // Refused here even if the sweeper has not reached this booking yet.
    if (booking.expired) return { status: 'EXPIRED', amountCents };

    // Saved before charging, so a crash mid-charge leaves a record to reconcile.
    await trx
      .insertInto('payments')
      .values({ booking_id: bookingId })
      .onConflict((conflict) => conflict.column('booking_id').doNothing())
      .execute();

    return { status: 'PENDING', amountCents };
  });
}

/** Records the charge and returns the booking's final status. */
async function settlePayment(
  db: Kysely<DB>,
  bookingId: string,
  charge: ChargeResult,
): Promise<BookingStatus> {
  return db.transaction().execute(async (trx) => {
    const booking = await lockBooking(trx, bookingId);
    if (!booking) throw new Error(`Booking ${bookingId} disappeared during payment`);

    let { status } = booking;
    // Not PENDING means a duplicate request or the sweeper got here first. Their
    // decision stands; only the payment still has to be recorded.
    if (status === 'PENDING') {
      if (charge.status === 'declined') status = 'FAILED';
      else if (booking.expired) status = 'EXPIRED';
      else status = 'CONFIRMED';

      await trx.updateTable('bookings').set({ status }).where('id', '=', bookingId).execute();

      if (status === 'CONFIRMED') {
        await trx
          .updateTable('tickets')
          .set({ status: 'SOLD' })
          .where('booking_id', '=', bookingId)
          .execute();
      } else {
        await releaseTickets(trx, [bookingId]);
      }
    }

    if (charge.status === 'declined') {
      await trx
        .updateTable('payments')
        .set({ status: 'FAILED' })
        .where('booking_id', '=', bookingId)
        .execute();
    } else {
      await trx
        .updateTable('payments')
        .set({
          // Charged, but the hold expired meanwhile and the tickets may already
          // belong to someone else. The buyer is owed a refund, not a ticket.
          status: status === 'CONFIRMED' ? 'SUCCEEDED' : 'REFUND_REQUIRED',
          provider_ref: charge.reference,
        })
        .where('booking_id', '=', bookingId)
        .execute();
    }

    return status;
  });
}
