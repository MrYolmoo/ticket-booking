import { MOCK_USERS, type UserId } from '@ticket-booking/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from './errors.js';

/**
 * Identifies the caller from the X-User-Id header.
 *
 * Stands in for real authentication, which is out of scope. In production this
 * would verify a session or token; a header anyone can set proves nothing.
 */
export function requireUser(request: FastifyRequest): UserId {
  const user = MOCK_USERS.find(({ id }) => id === request.headers['x-user-id']);
  if (!user) throw new AppError('UNKNOWN_USER', 'X-User-Id must be one of the mock users');
  return user.id;
}
