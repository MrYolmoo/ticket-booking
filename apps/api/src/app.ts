import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

/** Builds the app without listening, so tests can call it through `app.inject()`. */
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);

  // Liveness only: it must not touch the database, or a short database outage
  // would make the orchestrator restart every healthy API instance.
  app.get('/healthz', () => ({ status: 'ok' }));

  return app;
}
