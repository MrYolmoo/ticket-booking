import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';
import { createSimulatedProvider } from './payments/provider.js';

const config = loadConfig();
const db = createDb(config.DATABASE_URL);
const app = buildApp(
  {
    db,
    payments: createSimulatedProvider({ latencyMs: 500 }),
    holdTtlSeconds: config.HOLD_TTL_SECONDS,
  },
  { logger: { level: config.LOG_LEVEL } },
);

try {
  await app.listen({ host: '0.0.0.0', port: config.PORT });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
