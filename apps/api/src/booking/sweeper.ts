import { setTimeout as sleep } from 'node:timers/promises';
import { sql, type Kysely } from 'kysely';
import type { DB } from '../db/types.js';
import { releaseTickets } from './release.js';

const BATCH_SIZE = 100;

/**
 * Expires one batch of unpaid holds and puts their tickets back on sale.
 * Returns how many bookings it expired.
 *
 * Every API instance can run this at once: SKIP LOCKED gives each one different
 * bookings, and passes over any booking a payment is settling at that moment.
 */
export async function expireHolds(db: Kysely<DB>): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const expired = await trx
      .selectFrom('bookings')
      .select('id')
      .where('status', '=', 'PENDING')
      .where('hold_expires_at', '<=', sql<Date>`now()`)
      .orderBy('hold_expires_at')
      .limit(BATCH_SIZE)
      .forUpdate()
      .skipLocked()
      .execute();
    if (expired.length === 0) return 0;

    const ids = expired.map(({ id }) => id);
    await trx.updateTable('bookings').set({ status: 'EXPIRED' }).where('id', 'in', ids).execute();
    await releaseTickets(trx, ids);
    return ids.length;
  });
}

export interface SweeperOptions {
  db: Kysely<DB>;
  intervalMs: number;
  onExpired: (count: number) => void;
  onError: (error: unknown) => void;
}

/** Sweeps until stopped. The returned function resolves once any running sweep has finished. */
export function startSweeper({ db, intervalMs, onExpired, onError }: SweeperOptions) {
  const stopping = new AbortController();

  const run = async () => {
    while (!stopping.signal.aborted) {
      try {
        const count = await expireHolds(db);
        if (count > 0) onExpired(count);
        // A full batch means there are probably more, so go again without waiting.
        if (count === BATCH_SIZE) continue;
      } catch (error) {
        // Payment refuses expired holds by itself, so a missed sweep only delays
        // the resale of tickets. Report it and try again next time.
        onError(error);
      }
      await sleep(intervalMs, undefined, { signal: stopping.signal }).catch(() => undefined);
    }
  };
  const finished = run();

  return async (): Promise<void> => {
    stopping.abort();
    await finished;
  };
}
