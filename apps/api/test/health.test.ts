import { afterAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createTestDb } from './database.js';

const db = createTestDb();
const app = buildApp({ db, holdTtlSeconds: 600 });
afterAll(async () => {
  await app.close();
  await db.destroy();
});

it('reports liveness', async () => {
  const response = await app.inject({ method: 'GET', url: '/healthz' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});
