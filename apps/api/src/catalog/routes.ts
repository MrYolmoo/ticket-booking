import { TierCodeSchema } from '@ticket-booking/shared';
import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { DB } from '../db/types.js';
import { AppError, parseInput } from '../http/errors.js';
import { findEvent, listAvailableTickets, listEvents } from './queries.js';

const EventParamsSchema = z.object({
  eventId: z.coerce.number().pipe(z.int32().positive()),
});

const TicketsQuerySchema = z.object({
  tier: TierCodeSchema,
  after: z.coerce.number().pipe(z.int32().nonnegative()).default(0),
  limit: z.coerce.number().pipe(z.int().min(1).max(200)).default(100),
});

// Availability may be a moment out of date: the hold re-checks every ticket under
// a lock, so a stale count can disappoint a buyer but never sell a ticket twice.
// One second of shared caching lets a CDN absorb polling from every viewer.
const CACHE_CONTROL = 'public, max-age=1, stale-while-revalidate=5';

export function registerCatalogRoutes(app: FastifyInstance, db: Kysely<DB>): void {
  app.get('/api/events', async (_request, reply) => {
    const events = await listEvents(db);
    return reply.header('cache-control', CACHE_CONTROL).send(events);
  });

  app.get('/api/events/:eventId', async (request, reply) => {
    const { eventId } = parseInput(EventParamsSchema, request.params);

    const event = await findEvent(db, eventId);
    if (!event) throw new AppError('NOT_FOUND', 'Event not found');

    return reply.header('cache-control', CACHE_CONTROL).send(event);
  });

  app.get('/api/events/:eventId/tickets', async (request, reply) => {
    const { eventId } = parseInput(EventParamsSchema, request.params);
    const query = parseInput(TicketsQuerySchema, request.query);

    const page = await listAvailableTickets(db, { eventId, ...query });
    return reply.header('cache-control', CACHE_CONTROL).send(page);
  });
}
