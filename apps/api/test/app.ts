import type { FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { buildApp } from '../src/app.js';
import type { DB } from '../src/db/types.js';
import { createSimulatedProvider } from '../src/payments/provider.js';

export function buildTestApp(db: Kysely<DB>): FastifyInstance {
  return buildApp({
    db,
    payments: createSimulatedProvider({ latencyMs: 0 }),
    holdTtlSeconds: 600,
  });
}
