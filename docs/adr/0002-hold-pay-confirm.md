# 0002: Hold, then pay, then confirm

**Status:** accepted

**Context.** Payment providers are slow and can fail. Holding database locks while waiting on them would destroy throughput.

**Decision.** Booking is two short transactions around an external call: hold tickets (booking `PENDING`, 10-minute TTL) → call the payment provider with no transaction open → confirm (`SOLD`) or release. Expired holds are released by a sweeper, and confirm rejects expired holds on its own.

**Consequences.** Tickets can be unavailable for up to the TTL while a user decides. A payment can succeed after its hold expired; that booking stays expired and the payment is flagged for refund.
