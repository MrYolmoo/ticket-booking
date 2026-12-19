import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PaymentOutcome } from '@ticket-booking/shared';

export interface ChargeRequest {
  /** Repeating a charge with the same key must never take the money twice. */
  idempotencyKey: string;
  amountCents: number;
  simulateOutcome: PaymentOutcome;
}

export type ChargeResult = { status: 'succeeded'; reference: string } | { status: 'declined' };

export interface PaymentProvider {
  charge(request: ChargeRequest): Promise<ChargeResult>;
}

/**
 * Stands in for a real provider: slow, and idempotent the way Stripe is. Results
 * live in memory, so unlike a real provider they are lost when the API restarts.
 */
export function createSimulatedProvider({ latencyMs }: { latencyMs: number }): PaymentProvider {
  const charges = new Map<string, Promise<ChargeResult>>();

  const process = async ({ simulateOutcome }: ChargeRequest): Promise<ChargeResult> => {
    await sleep(latencyMs);
    return simulateOutcome === 'success'
      ? { status: 'succeeded', reference: `sim_${randomUUID()}` }
      : { status: 'declined' };
  };

  return {
    charge(request) {
      const charge = charges.get(request.idempotencyKey) ?? process(request);
      charges.set(request.idempotencyKey, charge);
      return charge;
    },
  };
}
