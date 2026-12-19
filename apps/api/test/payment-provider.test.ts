import { expect, it } from 'vitest';
import { createSimulatedProvider } from '../src/payments/provider.js';

it('charges once when the same key is sent twice', async () => {
  const provider = createSimulatedProvider({ latencyMs: 0 });
  const charge = (idempotencyKey: string) =>
    provider.charge({ idempotencyKey, amountCents: 100, simulateOutcome: 'success' });

  const [first, repeat, other] = await Promise.all([charge('a'), charge('a'), charge('b')]);

  expect(repeat).toEqual(first);
  expect(other).not.toEqual(first);
});
