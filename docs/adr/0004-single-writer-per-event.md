# 0004: One write region per event

**Status:** accepted (design intent; not deployed)

**Context.** Users are global, but ticket inventory needs strong consistency.

**Decision.** All bookings for an event are written to one primary database (the event's home region). Other regions serve reads and forward writes. Aurora PostgreSQL Global Database provides replicas and managed cross-region failover.

**Rejected.** Multi-master stores with last-writer-wins conflict resolution (e.g. DynamoDB global tables): two regions could sell the same ticket.

**Consequences.** Far-away users pay one cross-region round trip (~100–250 ms) on booking, which fits the 500 ms p95 budget. Globally consistent databases (Spanner, CockroachDB, Aurora DSQL) are the option if that stops being true.
