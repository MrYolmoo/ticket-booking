import { z } from 'zod';
import { TicketSchema, TierCodeSchema } from './catalog.js';

/** Limits hoarding, and keeps the number of rows one hold can lock small. */
export const MAX_TICKETS_PER_BOOKING = 10;

export const CreateBookingRequestSchema = z.object({
  eventId: z.int32().positive(),
  items: z
    .array(
      z.object({
        tier: TierCodeSchema,
        quantity: z.int().min(1).max(MAX_TICKETS_PER_BOOKING),
      }),
    )
    .min(1)
    .refine((items) => new Set(items.map((item) => item.tier)).size === items.length, {
      error: 'Each tier may appear only once',
    })
    .refine(
      (items) => items.reduce((sum, item) => sum + item.quantity, 0) <= MAX_TICKETS_PER_BOOKING,
      { error: `A booking can have at most ${MAX_TICKETS_PER_BOOKING} tickets` },
    ),
});
export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;

export const BookingStatusSchema = z.enum(['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED']);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const BookingSchema = z.object({
  id: z.uuid(),
  eventId: z.int(),
  status: BookingStatusSchema,
  totalCents: z.int(),
  holdExpiresAt: z.iso.datetime(),
  items: z.array(z.object({ tier: TierCodeSchema, quantity: z.int(), unitPriceCents: z.int() })),
  /** Empty once a booking has failed or expired, because its tickets were released. */
  tickets: z.array(TicketSchema),
});
export type Booking = z.infer<typeof BookingSchema>;

/** Lets the caller choose how the simulated payment ends. */
export const PaymentOutcomeSchema = z.enum(['success', 'decline']);
export type PaymentOutcome = z.infer<typeof PaymentOutcomeSchema>;

export const PayBookingRequestSchema = z.object({
  simulateOutcome: PaymentOutcomeSchema.default('success'),
});
export type PayBookingRequest = z.input<typeof PayBookingRequestSchema>;
