import { buildApp } from './app.js';
import { startSweeper } from './booking/sweeper.js';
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

const stopSweeper = startSweeper({
  db,
  intervalMs: 5_000,
  onExpired: (count) => app.log.info({ count }, 'Expired unpaid holds'),
  onError: (error) => app.log.error(error, 'Expiry sweep failed'),
});

// Lets requests in progress, such as a payment, finish before a deploy stops the
// process. The database closes last because the other two still need it.
async function shutdown(): Promise<void> {
  await Promise.all([app.close(), stopSweeper()]);
  await db.destroy();
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
