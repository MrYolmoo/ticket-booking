import { existsSync } from 'node:fs';
import path from 'node:path';

const ENV_FILE = path.join(import.meta.dirname, '../../../.env');

/** Reads only TEST_DATABASE_URL, so tests can never fall back to the development database. */
export function testDatabaseUrl(): string {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env.');
  return url;
}
