# 0003: Idempotency keys for booking creation

**Status:** accepted

**Context.** Clients retry on timeouts and users double-click. Without protection a retry can create a second hold.

**Decision.** `POST /api/bookings` requires an `Idempotency-Key` header, created by the client when checkout starts and reused on every retry. The key is inserted in the same transaction as the hold. A repeat with the same body returns the original booking in its current state; a repeat with a different body is rejected with 422.

**Consequences.** One extra table and insert per booking. Keys can be pruned after 24 hours.
