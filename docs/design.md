# Design: Concert Ticket Booking

Status: accepted · Scope: take-home assignment

## Goals

- Book tickets in three tiers: VIP ($100), Front Row ($50), General Admission ($10). Quantity of 1+ per tier.
- Two users can never book the same ticket, even under heavy concurrency.
- Users anywhere in the world; prices shown in USD.
- Design intent for 99.99% availability, ~1M DAU, ~50k concurrent users, booking p95 < 500 ms.

Out of scope: auth (users are mocked), real payments (simulated), multi-region deployment (described, not built).

## Core model

Every ticket is its own row with a status: `AVAILABLE → HELD → SOLD`, or back to `AVAILABLE` when a hold fails or expires.

```
events ─< ticket_tiers ─< tickets >─ bookings ─< booking_items
                                         └── payments
```

- `tickets.booking_id` is a single column, so a ticket can belong to at most one booking.
- A `CHECK` constraint ties `status` and `booking_id` together, so "available but owned" or "sold but unowned" can't be stored.
- Prices are stored as integer cents and snapshotted on the booking. The client never sends a price.

## Booking flow

1. **Hold** — `POST /api/bookings` with `{ eventId, items: [{ tier, quantity }] }` and an `Idempotency-Key`.
   In one short transaction, the server claims free ticket rows with `SELECT … FOR UPDATE SKIP LOCKED`, marks them `HELD`, and creates a `PENDING` booking that expires in 10 minutes. All tiers succeed or nothing is held.
2. **Pay** — `POST /api/bookings/:id/pay`. The simulated provider is called **outside** any database transaction, so no lock is held while waiting on it.
3. **Confirm or release** — success: booking `CONFIRMED`, tickets `SOLD`. Failure: booking `FAILED`, tickets back to `AVAILABLE`.
4. **Expire** — a sweeper releases holds that were not paid in time. Confirm also refuses an expired hold itself, so correctness never depends on sweeper timing.

## Why this prevents double-booking

- **Row locks:** `FOR UPDATE` lets only one transaction change a ticket row at a time.
- **`SKIP LOCKED`:** concurrent buyers take _different_ free rows instead of queueing on the same ones. There is no single hot row to contend on.
- **Re-check under READ COMMITTED:** after Postgres acquires the lock it re-evaluates `status = 'AVAILABLE'` against the latest row version, so a row someone else just held is not taken.
- **Database constraints** reject invalid states even if application code is wrong.
- **State transitions lock the booking row first**, so "payment confirms" and "sweeper expires" can't both win.
- **Idempotency keys**, stored in the same transaction as the hold, make retries and double-clicks return the original booking instead of creating a second one.

## Known trade-offs

- `SKIP LOCKED` can briefly report "not enough tickets" while another transaction holds rows it later rolls back. This false sold-out is rare and self-correcting; the user can retry.
- Server-assigned seats ("best available") instead of seat picking: less contention and simpler UX. Seat picking would reuse the same locking on specific ticket ids.
- Postgres is the only datastore in v1. Redis, queues and WebSockets are scale-out steps, not correctness requirements.

## Scale and availability (described, not built)

- **Reads** (availability) are cacheable for ~1 s at a CDN, so polling from 50k users becomes a trickle at the origin.
- **Writes for an event go to one primary database** (a "home region" per event, e.g. Aurora PostgreSQL Global Database). Multi-master stores with last-writer-wins could sell one ticket in two regions, so they are rejected for inventory.
- **99.99%:** stateless API across 3 AZs, Multi-AZ database with automatic failover, cross-region failover runbook, read-only degraded mode, waiting room for on-sales, canary deploys with automatic rollback.
- **p95 < 500 ms:** one short transaction per hold, no external calls inside it, partial index for free tickets, pooled connections, bounded lock waits.

See `docs/adr/` for individual decisions.
