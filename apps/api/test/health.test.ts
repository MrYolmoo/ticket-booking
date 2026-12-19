import { afterAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const app = buildApp();
afterAll(() => app.close());

it('reports liveness', async () => {
  const response = await app.inject({ method: 'GET', url: '/healthz' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});
