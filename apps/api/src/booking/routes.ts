import { CreateBookingRequestSchema } from '@ticket-booking/shared';
import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import type { DB } from '../db/types.js';
import { parseInput } from '../http/errors.js';
import { requireUser } from '../http/user.js';
import { holdTickets } from './hold.js';
import { findBooking } from './queries.js';

export interface BookingDependencies {
  db: Kysely<DB>;
  holdTtlSeconds: number;
}

export function registerBookingRoutes(
  app: FastifyInstance,
  { db, holdTtlSeconds }: BookingDependencies,
): void {
  app.post('/api/bookings', async (request, reply) => {
    const userId = requireUser(request);
    const body = parseInput(CreateBookingRequestSchema, request.body);

    const bookingId = await holdTickets(db, { userId, request: body, holdTtlSeconds });

    return reply.code(201).send(await findBooking(db, { bookingId, userId }));
  });
}
