import type { EventDetail, EventSummary, TicketPage, TierCode } from '@ticket-booking/shared';
import type { Kysely } from 'kysely';
import type { DB } from '../db/types.js';

export async function listEvents(db: Kysely<DB>): Promise<EventSummary[]> {
  const rows = await db.selectFrom('events').selectAll().orderBy('starts_at').execute();
  return rows.map(({ starts_at, ...event }) => ({ ...event, startsAt: starts_at.toISOString() }));
}

export async function findEvent(db: Kysely<DB>, eventId: number): Promise<EventDetail | undefined> {
  const event = await db
    .selectFrom('events')
    .selectAll()
    .where('id', '=', eventId)
    .executeTakeFirst();
  if (!event) return undefined;

  const tiers = await db
    .selectFrom('ticket_tiers as tier')
    .select((eb) => [
      'tier.code',
      'tier.name',
      'tier.price_cents as priceCents',
      // Counted from the ticket rows, so it can never drift from the inventory.
      // tickets_available_idx keeps this to free tickets only.
      eb
        .selectFrom('tickets')
        .select((count) => count.cast<number>(count.fn.countAll(), 'integer').as('count'))
        .whereRef('tickets.tier_id', '=', 'tier.id')
        .where('tickets.status', '=', 'AVAILABLE')
        .$asScalar()
        .$notNull()
        .as('available'),
    ])
    .where('tier.event_id', '=', eventId)
    .orderBy('tier.price_cents', 'desc')
    .execute();

  return {
    id: event.id,
    name: event.name,
    venue: event.venue,
    startsAt: event.starts_at.toISOString(),
    tiers,
  };
}

export async function listAvailableTickets(
  db: Kysely<DB>,
  query: { eventId: number; tier: TierCode; after: number; limit: number },
): Promise<TicketPage> {
  // Pages by id rather than OFFSET: tickets leave this list as they sell, which
  // would shift an offset and make the reader skip some.
  const rows = await db
    .selectFrom('tickets')
    .innerJoin('ticket_tiers as tier', 'tier.id', 'tickets.tier_id')
    .select(['tickets.id', 'tier.code as tier', 'tickets.seat_label as seatLabel'])
    .where('tier.event_id', '=', query.eventId)
    .where('tier.code', '=', query.tier)
    .where('tickets.status', '=', 'AVAILABLE')
    .where('tickets.id', '>', query.after)
    .orderBy('tickets.id')
    .limit(query.limit + 1) // one extra row tells us whether another page exists
    .execute();

  const tickets = rows.slice(0, query.limit);
  const hasMore = rows.length > query.limit;
  return { tickets, nextAfter: hasMore ? (tickets.at(-1)?.id ?? null) : null };
}
