import { z } from 'zod';

export const TierCodeSchema = z.enum(['VIP', 'FRONT_ROW', 'GA']);
export type TierCode = z.infer<typeof TierCodeSchema>;

export const EventSummarySchema = z.object({
  id: z.int(),
  name: z.string(),
  venue: z.string(),
  /** UTC. Clients render it in the viewer's time zone. */
  startsAt: z.iso.datetime(),
});
export type EventSummary = z.infer<typeof EventSummarySchema>;

export const TierSchema = z.object({
  code: TierCodeSchema,
  name: z.string(),
  /** US cents. */
  priceCents: z.int(),
  available: z.int(),
});
export type Tier = z.infer<typeof TierSchema>;

export const EventDetailSchema = EventSummarySchema.extend({ tiers: z.array(TierSchema) });
export type EventDetail = z.infer<typeof EventDetailSchema>;

export const TicketSchema = z.object({
  id: z.int(),
  tier: TierCodeSchema,
  seatLabel: z.string(),
});
export type Ticket = z.infer<typeof TicketSchema>;

export const TicketPageSchema = z.object({
  tickets: z.array(TicketSchema),
  /** Pass as `after` to get the next page. Null on the last page. */
  nextAfter: z.int().nullable(),
});
export type TicketPage = z.infer<typeof TicketPageSchema>;
