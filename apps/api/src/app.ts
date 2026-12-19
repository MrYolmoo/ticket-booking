import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Kysely } from 'kysely';
import { registerCatalogRoutes } from './catalog/routes.js';
import type { DB } from './db/types.js';
import { registerErrorHandling } from './http/errors.js';

export interface AppDependencies {
  db: Kysely<DB>;
}

/** Builds the app without listening, so tests can call it through `app.inject()`. */
export function buildApp(
  { db }: AppDependencies,
  options: FastifyServerOptions = {},
): FastifyInstance {
  const app = Fastify(options);
  registerErrorHandling(app);

  // Liveness only: it must not touch the database, or a short database outage
  // would make the orchestrator restart every healthy API instance.
  app.get('/healthz', () => ({ status: 'ok' }));

  registerCatalogRoutes(app, db);

  return app;
}
