import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerBookingRoutes, type BookingDependencies } from './booking/routes.js';
import { registerCatalogRoutes } from './catalog/routes.js';
import { registerErrorHandling } from './http/errors.js';

export type AppDependencies = BookingDependencies;

/** Builds the app without listening, so tests can call it through `app.inject()`. */
export function buildApp(
  dependencies: AppDependencies,
  options: FastifyServerOptions = {},
): FastifyInstance {
  const app = Fastify(options);
  registerErrorHandling(app);

  // Liveness only: it must not touch the database, or a short database outage
  // would make the orchestrator restart every healthy API instance.
  app.get('/healthz', () => ({ status: 'ok' }));

  registerCatalogRoutes(app, dependencies.db);
  registerBookingRoutes(app, dependencies);

  return app;
}
