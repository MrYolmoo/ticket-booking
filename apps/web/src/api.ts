import {
  ApiErrorSchema,
  BookingSchema,
  EventDetailSchema,
  EventSummarySchema,
  TicketPageSchema,
  type CreateBookingRequest,
  type ErrorCode,
  type PaymentOutcome,
  type TierCode,
  type UserId,
} from '@ticket-booking/shared';
import type { z } from 'zod';

/** An error the API reported on purpose. Anything else is a network or server failure. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Retrying helps when the request got lost, not when the API understood it and said no. */
export function isRetryable(failureCount: number, error: Error): boolean {
  return !(error instanceof ApiError) && failureCount < 2;
}

interface RequestOptions {
  userId?: UserId;
  idempotencyKey?: string;
  /** Sends a POST with this JSON body. */
  body?: unknown;
}

async function request<T extends z.ZodType>(
  schema: T,
  path: string,
  { userId, idempotencyKey, body }: RequestOptions = {},
): Promise<{ data: z.output<T>; response: Response }> {
  const headers = new Headers();
  if (userId) headers.set('x-user-id', userId);
  if (idempotencyKey) headers.set('idempotency-key', idempotencyKey);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const response = await fetch(`/api${path}`, {
    headers,
    // Availability is cached for CDNs. Skipping the browser's own copy stops each
    // poll from showing the previous poll's numbers.
    cache: 'no-store',
    ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
  });

  // A proxy in front of the API can answer with something that is not JSON.
  const json: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(json);
    if (parsed.success && response.status < 500) {
      throw new ApiError(parsed.data.error.code, parsed.data.error.message);
    }
    throw new Error(`Request failed with status ${response.status}`);
  }
  return { data: schema.parse(json), response };
}

export const fetchEvents = async () => (await request(EventSummarySchema.array(), '/events')).data;

export const fetchEvent = async (eventId: number) =>
  (await request(EventDetailSchema, `/events/${eventId}`)).data;

export const fetchTickets = async (eventId: number, tier: TierCode, after: number) =>
  (await request(TicketPageSchema, `/events/${eventId}/tickets?tier=${tier}&after=${after}`)).data;

export const createBooking = async (
  userId: UserId,
  idempotencyKey: string,
  body: CreateBookingRequest,
) => (await request(BookingSchema, '/bookings', { userId, idempotencyKey, body })).data;

/**
 * Also reports how far this device's clock is from the server's, for the countdown.
 * The Date header drops fractions of a second, so a full second is added: the
 * countdown may end slightly early, but never after the hold has expired.
 */
export async function fetchBooking(userId: UserId, bookingId: string) {
  const { data, response } = await request(BookingSchema, `/bookings/${bookingId}`, { userId });
  const serverTime = Date.parse(response.headers.get('date') ?? '');
  return {
    booking: data,
    clockOffsetMs: Number.isNaN(serverTime) ? 0 : serverTime + 1000 - Date.now(),
  };
}

export const payBooking = async (
  userId: UserId,
  bookingId: string,
  simulateOutcome: PaymentOutcome,
) =>
  (
    await request(BookingSchema, `/bookings/${bookingId}/pay`, {
      userId,
      body: { simulateOutcome },
    })
  ).data;
