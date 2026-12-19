# 0001: One row per ticket instead of a counter per tier

**Status:** accepted

**Context.** Bookings must never oversell, and many users buy the same tier at once.

**Options.**

- Counter per tier: `UPDATE tiers SET available = available - n WHERE available >= n`. Simple and atomic, but every buyer of a tier waits on the same row lock.
- One row per ticket, claimed with `SELECT … FOR UPDATE SKIP LOCKED`.

**Decision.** One row per ticket. Concurrent buyers lock different rows in parallel, each ticket has an identity (seat label), and the schema itself guarantees a ticket belongs to at most one booking.

**Consequences.** More rows (fine: a concert has thousands, not billions). Availability counts are computed with a partial index instead of read from a column.
