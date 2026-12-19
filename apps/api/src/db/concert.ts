import { sql, type Kysely } from 'kysely';
import type { DB, TicketTierCode } from './types.js';

const TIERS = [
  { code: 'VIP', name: 'VIP', price_cents: 100_00 },
  { code: 'FRONT_ROW', name: 'Front Row', price_cents: 50_00 },
  { code: 'GA', name: 'General Admission', price_cents: 10_00 },
] as const;

export interface ConcertOptions {
  name: string;
  venue: string;
  startsAt: Date;
  /** Number of tickets to create in each tier. */
  quantities: Record<TicketTierCode, number>;
}

/** Creates an event with its tiers and one row per ticket. Returns the event id. */
export async function createConcert(db: Kysely<DB>, options: ConcertOptions): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const event = await trx
      .insertInto('events')
      .values({ name: options.name, venue: options.venue, starts_at: options.startsAt })
      .returning('id')
      .executeTakeFirstOrThrow();

    const tiers = await trx
      .insertInto('ticket_tiers')
      .values(TIERS.map((tier) => ({ ...tier, event_id: event.id })))
      .returning(['id', 'code'])
      .execute();

    for (const tier of tiers) {
      await sql`
        INSERT INTO tickets (tier_id, seat_label)
        SELECT ${tier.id}::int, ${tier.code}::text || '-' || lpad(n::text, 4, '0')
        FROM generate_series(1, ${options.quantities[tier.code]}::int) AS n
      `.execute(trx);
    }

    return event.id;
  });
}
