import type { Transaction } from 'kysely';
import type { DB } from '../db/types.js';

/** Puts the tickets of failed or expired bookings back on sale. */
export async function releaseTickets(trx: Transaction<DB>, bookingIds: string[]): Promise<void> {
  await trx
    .updateTable('tickets')
    .set({ status: 'AVAILABLE', booking_id: null })
    .where('booking_id', 'in', bookingIds)
    .where('status', '=', 'HELD')
    .execute();
}
