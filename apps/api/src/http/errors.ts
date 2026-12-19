import type { ApiError, ErrorCode } from '@ticket-booking/shared';
import type { FastifyError, FastifyInstance } from 'fastify';
import { z } from 'zod';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNKNOWN_USER: 400,
  PAYMENT_DECLINED: 402,
  NOT_FOUND: 404,
  INSUFFICIENT_INVENTORY: 409,
  HOLD_EXPIRED: 409,
  IDEMPOTENCY_MISMATCH: 422,
  INTERNAL_ERROR: 500,
};

/** An expected failure whose message is safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Validates untrusted request data. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('VALIDATION_ERROR', z.prettifyError(result.error));
  return result.data;
}

function body(code: ErrorCode, message: string): ApiError {
  return { error: { code, message } };
}

/** Gives every error response the same shape, including ones Fastify raises itself. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(body('NOT_FOUND', 'Route not found')),
  );

  app.setErrorHandler<FastifyError | AppError>((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(STATUS_BY_CODE[error.code]).send(body(error.code, error.message));
    }

    // Fastify's own client errors, such as malformed JSON.
    if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send(body('VALIDATION_ERROR', error.message));
    }

    // Anything else is a bug or an outage: log the details, but never expose them.
    request.log.error(error);
    return reply.code(500).send(body('INTERNAL_ERROR', 'Something went wrong'));
  });
}
