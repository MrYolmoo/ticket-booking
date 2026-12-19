# 0005: Postgres as the only datastore in v1

**Status:** accepted

**Context.** Redis, queues and WebSockets all help at scale, but each adds a failure mode and a second source of truth.

**Decision.** Postgres alone for v1. Correctness comes from row locks and constraints, which are easy to test and reason about. Fastify + Kysely keep the locking SQL explicit in the code.

**Later.** Redis for sold-out flags, rate limits and cached availability; SQS with an outbox table for post-booking side effects; SSE/WebSockets for live counts.
