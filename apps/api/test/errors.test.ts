import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app.js';
import { AppError, parseInput } from '../src/http/errors.js';
import { createTestDb } from './database.js';

const db = createTestDb();
const app = buildApp({ db, holdTtlSeconds: 600 });
app.get('/app-error', () => {
  throw new AppError('INSUFFICIENT_INVENTORY', 'Only 1 left');
});
app.get('/crash', () => {
  throw new Error('password=hunter2');
});
app.post('/validate', (request) => parseInput(z.object({ n: z.int() }), request.body));
afterAll(async () => {
  await app.close();
  await db.destroy();
});

describe('error responses', () => {
  it('maps an AppError to its status and code', async () => {
    const response = await app.inject('/app-error');

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: { code: 'INSUFFICIENT_INVENTORY', message: 'Only 1 left' },
    });
  });

  it('hides the details of unexpected errors', async () => {
    const response = await app.inject('/crash');

    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INTERNAL_ERROR');
    expect(response.body).not.toContain('hunter2');
  });

  it.each([
    ['invalid input', '{"n":"x"}'],
    ['malformed JSON', '{'],
  ])('reports %s as a validation error', async (_name, payload) => {
    const response = await app.inject({
      method: 'POST',
      url: '/validate',
      headers: { 'content-type': 'application/json' },
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('uses the same shape for unknown routes', async () => {
    const response = await app.inject('/nope');

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
  });
});
