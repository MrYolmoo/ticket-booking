import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { DB } from './types.js';

export function createDb(connectionString: string): Kysely<DB> {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    // Fail fast when the pool is exhausted rather than queueing requests forever.
    connectionTimeoutMillis: 2_000,
  });

  // An idle connection can drop (e.g. database failover). The pool replaces it,
  // but without a listener Node treats the event as fatal and kills the process.
  pool.on('error', (error) => {
    process.stderr.write(`Idle Postgres connection failed: ${error.message}\n`);
  });

  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
