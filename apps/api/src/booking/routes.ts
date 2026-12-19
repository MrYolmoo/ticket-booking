import { CreateBookingRequestSchema, PayBookingRequestSchema } from '@ticket-booking/shared';
import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { DB } from '../db/types.js';
import { AppError, parseInput } from '../http/errors.js';
import { requireUser } from '../http/user.js';
import type { PaymentProvider } from '../payments/provider.js';
import { holdTickets } from './hold.js';
import { payBooking } from './pay.js';
import { findBooking } from './queries.js';

const IdempotencyHeadersSchema = z.object({
  'idempotency-key': z.string().min(1).max(200),
});

const BookingParamsSchema = z.object({ bookingId: z.uuid() });

export interface BookingDependencies {
  db: Kysely<DB>;
  payments: PaymentProvider;
  holdTtlSeconds: number;
}

export function registerBookingRoutes(
  app: FastifyInstance,
  { db, payments, holdTtlSeconds }: BookingDependencies,
): void {
  app.post('/api/bookings', async (request, reply) => {
    const userId = requireUser(request);
    const body = parseInput(CreateBookingRequestSchema, request.body);

    const headers = parseInput(IdempotencyHeadersSchema, request.headers);

    const bookingId = await holdTickets(db, {
      userId,
      request: body,
      holdTtlSeconds,
      idempotencyKey: headers['idempotency-key'],
    });

    return reply.code(201).send(await findBooking(db, { bookingId, userId }));
  });

  app.get('/api/bookings/:bookingId', async (request) => {
    const userId = requireUser(request);
    const { bookingId } = parseInput(BookingParamsSchema, request.params);

    const booking = await findBooking(db, { bookingId, userId });
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found');
    return booking;
  });

  app.post('/api/bookings/:bookingId/pay', async (request) => {
    const userId = requireUser(request);
    const { bookingId } = parseInput(BookingParamsSchema, request.params);
    const { simulateOutcome } = parseInput(PayBookingRequestSchema, request.body ?? {});

    await payBooking(db, payments, { bookingId, userId, simulateOutcome });
    return findBooking(db, { bookingId, userId });
  });
}
