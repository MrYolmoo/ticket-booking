import { z } from 'zod';

export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNKNOWN_USER',
  'NOT_FOUND',
  'INSUFFICIENT_INVENTORY',
  'IDEMPOTENCY_MISMATCH',
  'HOLD_EXPIRED',
  'PAYMENT_DECLINED',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** Every error response has this shape. Clients branch on `code`, never on `message`. */
export const ApiErrorSchema = z.object({
  error: z.object({ code: ErrorCodeSchema, message: z.string() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
