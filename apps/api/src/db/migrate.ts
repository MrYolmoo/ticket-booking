import { loadConfig } from '../config.js';
import { createDb } from './client.js';
import { migrateToLatest } from './migrator.js';

const db = createDb(loadConfig().DATABASE_URL);

try {
  const applied = await migrateToLatest(db);
  process.stdout.write(
    applied.length > 0 ? `Applied: ${applied.join(', ')}\n` : 'Already up to date.\n',
  );
} finally {
  await db.destroy();
}
