import { createHash } from 'node:crypto';
import type { CreateBookingRequest } from '@ticket-booking/shared';
import type { Transaction } from 'kysely';
import type { DB } from '../db/types.js';
import { AppError } from '../http/errors.js';

/** The same order always hashes the same, whatever order its tiers are listed in. */
function hashRequest({ eventId, items }: CreateBookingRequest): string {
  const lines = items.map(({ tier, quantity }) => `${tier}:${quantity}`).sort();
  return createHash('sha256')
    .update(JSON.stringify([eventId, lines]))
    .digest('hex');
}

export interface ClaimInput {
  userId: string;
  key: string;
  request: CreateBookingRequest;
  /** Id the new booking will get if this claim succeeds. */
  bookingId: string;
}

/**
 * Claims an idempotency key for a new booking. Returns undefined if the key is
 * new, or the id of the booking an earlier request with this key created.
 *
 * Must run in the same transaction as the hold. The key and the booking are then
 * saved together or not at all, so a crash can never leave a used key without a
 * booking, and a failed hold frees its key so the buyer can retry.
 */
export async function claimIdempotencyKey(
  trx: Transaction<DB>,
  { userId, key, request, bookingId }: ClaimInput,
): Promise<string | undefined> {
  const requestHash = hashRequest(request);

  // If a duplicate request is in progress, Postgres makes this insert wait for it.
  // It then does nothing if the other committed, or succeeds if it rolled back.
  const claimed = await trx
    .insertInto('idempotency_keys')
    .values({ user_id: userId, key, request_hash: requestHash, booking_id: bookingId })
    .onConflict((conflict) => conflict.columns(['user_id', 'key']).doNothing())
    .returning('key')
    .executeTakeFirst();
  if (claimed) return undefined;

  const existing = await trx
    .selectFrom('idempotency_keys')
    .select(['request_hash', 'booking_id'])
    .where('user_id', '=', userId)
    .where('key', '=', key)
    .executeTakeFirstOrThrow();

  if (existing.request_hash !== requestHash) {
    throw new AppError(
      'IDEMPOTENCY_MISMATCH',
      'This Idempotency-Key was already used for a different booking',
    );
  }
  return existing.booking_id;
}
