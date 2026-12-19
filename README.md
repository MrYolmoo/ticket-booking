# Concert ticket booking

Book VIP ($100), Front Row ($50) and General Admission ($10) tickets for a concert, without two people ever getting the same ticket.

React and TypeScript in the browser, Node.js and TypeScript (Fastify, Kysely) on the server, Postgres for storage.

- [Run it](#run-it)
- [How double-booking is prevented](#how-double-booking-is-prevented)
- [Architecture](#architecture)
- [API](#api)
- [Trade-offs](#trade-offs)
- [Scale, availability and speed](#scale-availability-and-speed)
- [Testing](#testing)
- [How I used AI](#how-i-used-ai)
- [What I would do next](#what-i-would-do-next)

## Run it

You need Docker.

```bash
docker compose up --build
```

Open http://localhost:8080. The database is created and filled with a demo concert on the first start.

If port 8080 or 5432 is taken, choose others: `WEB_PORT=8090 DB_PORT=5433 docker compose up --build`.

### Things to try

- **Race two buyers.** Open the app in two tabs and pick a different user in each, top right. Each tab remembers its own user. Hold tickets in both and compare the ticket numbers.
- **Decline a payment.** Choose "Simulate a declined card" at checkout. The tickets go back on sale.
- **Let a hold run out.** Start with `HOLD_TTL_SECONDS=20 docker compose up` and wait at checkout.

### Development

You need Node.js 24 and pnpm as well as Docker.

```bash
pnpm install
cp .env.example .env
docker compose up --detach --wait db
pnpm db:migrate
pnpm db:seed
pnpm dev          # http://localhost:5173

pnpm test         # everything, against a separate test database
pnpm test:race    # only the double-booking tests
```

## How double-booking is prevented

Each ticket is its own database row with a status: `AVAILABLE`, `HELD` or `SOLD`. Booking has two steps. The buyer first **holds** tickets for 10 minutes, then **pays** to keep them.

### 1. Row locks decide who gets a ticket

Holding tickets runs this query inside a transaction ([`hold.ts`](apps/api/src/booking/hold.ts)):

```sql
SELECT id FROM tickets
WHERE tier_id = $1 AND status = 'AVAILABLE'
ORDER BY id
LIMIT $2
FOR UPDATE SKIP LOCKED
```

- `FOR UPDATE` locks the chosen rows until the transaction ends, so nobody else can claim them in the meantime.
- `SKIP LOCKED` makes other buyers take the next free tickets instead of queueing for the same ones.

If any tier is short, the whole transaction rolls back. A buyer gets everything they asked for or nothing.

### 2. The database rejects impossible states

A ticket has a single `booking_id`, so it cannot belong to two bookings. A constraint keeps it in step with the status, so "sold to nobody" and "free but owned" cannot be stored, even if the application has a bug ([schema](apps/api/migrations/0001_initial_schema.sql)):

```sql
CHECK ((status = 'AVAILABLE') = (booking_id IS NULL))
```

### 3. Retries do not create a second booking

The browser sends an `Idempotency-Key` with each order and reuses it for retries and double-clicks. The key is saved in the same transaction as the hold, so either both exist or neither does ([`idempotency.ts`](apps/api/src/booking/idempotency.ts)).

### 4. Payment and expiry cannot both win

A background sweeper releases unpaid holds. Payment and the sweeper both lock the booking row before changing it, so whichever gets there first decides the outcome ([`pay.ts`](apps/api/src/booking/pay.ts), [`sweeper.ts`](apps/api/src/booking/sweeper.ts)).

The payment provider is called between two short transactions, never inside one, so a slow payment does not hold locks. If a payment succeeds after the hold expired, the tickets may already belong to someone else, so the booking stays expired and the payment is marked for a refund.

### The evidence

`pnpm test:race` sends 200 simultaneous buyers after 50 tickets. To check that the test can really catch the problem, the locking was removed on purpose:

| Version                         | Result                                                          |
| ------------------------------- | --------------------------------------------------------------- |
| With `FOR UPDATE SKIP LOCKED`   | Exactly 50 buyers succeed, 150 are told the tier is short       |
| With all locking removed        | 200 buyers "succeed" for 50 tickets                             |
| With `SKIP LOCKED` removed only | A second race test, with mixed orders, gets stuck and times out |

## Architecture

```mermaid
flowchart LR
  browser[React app] -->|/api| nginx[nginx]
  nginx --> api[Fastify API + expiry sweeper]
  api --> db[(Postgres)]
  api -.->|outside any transaction| pay[Simulated payment provider]
```

```mermaid
stateDiagram-v2
  [*] --> PENDING: hold tickets
  PENDING --> CONFIRMED: payment succeeds
  PENDING --> FAILED: payment declined
  PENDING --> EXPIRED: not paid in time
```

| Folder            | Contents                                                                          |
| ----------------- | --------------------------------------------------------------------------------- |
| `apps/api`        | Server, SQL migrations and integration tests                                      |
| `apps/web`        | React app                                                                         |
| `packages/shared` | Request and response schemas used by both, so they cannot drift apart             |
| `docs`            | [Design written before the code](docs/design.md) and [decision records](docs/adr) |

## API

Booking requests need an `X-User-Id` header (`aiko`, `liam`, `maya` or `noah`), which stands in for authentication.

| Request                             | Purpose                                                   |
| ----------------------------------- | --------------------------------------------------------- |
| `GET /api/events`                   | List events                                               |
| `GET /api/events/:id`               | Event with price and tickets left per tier                |
| `GET /api/events/:id/tickets?tier=` | Individual available tickets, in pages                    |
| `POST /api/bookings`                | Hold tickets. Also needs an `Idempotency-Key` header      |
| `GET /api/bookings/:id`             | Your booking                                              |
| `POST /api/bookings/:id/pay`        | Pay, with `{"simulateOutcome": "success"}` or `"decline"` |

```bash
curl http://localhost:8080/api/bookings \
  -H 'content-type: application/json' -H 'x-user-id: aiko' -H 'idempotency-key: demo-1' \
  -d '{"eventId": 1, "items": [{"tier": "VIP", "quantity": 2}]}'
```

Every error has the same shape: `{"error": {"code": "INSUFFICIENT_INVENTORY", "message": "…"}}`.

## Trade-offs

| Decision                                | Instead of              | Why                                                          | Cost                                                                            |
| --------------------------------------- | ----------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| One row per ticket                      | A counter per tier      | With a counter, every buyer of a tier waits for the same row | More rows, and counts are calculated rather than read                           |
| `SKIP LOCKED`                           | Waiting for locked rows | Buyers never queue for a ticket or deadlock over one         | A tier can briefly look short while another buyer's failed order is rolled back |
| Server picks the tickets                | A seat map              | Buyers do not fight over the same seat                       | No choice of seat                                                               |
| Hold, then pay                          | Paying in one step      | No locks are held while waiting for a payment                | Abandoned tickets stay off sale until the hold expires                          |
| Kysely                                  | An ORM such as Prisma   | The locking query is visible and type-checked in the code    | Joins and result shapes are written by hand                                     |
| Only Postgres                           | Adding Redis or a queue | One source of truth, which is easier to prove correct        | Those are needed later for scale                                                |
| Checking for new counts every 3 seconds | WebSockets              | Simple, and a CDN can cache it                               | Counts can be a few seconds old. The hold always checks again                   |

Assumptions: at most 10 tickets per booking, and a declined card ends the booking so the buyer starts again.

## Scale, availability and speed

This section describes a production design on AWS. None of it is deployed, and the numbers are estimates rather than measurements.

```mermaid
flowchart LR
  users[Users worldwide] --> cdn[CloudFront]
  cdn -->|static files| s3[S3]
  cdn -->|API| lb[Load balancer] --> ecs[ECS Fargate, 3 zones]
  ecs --> proxy[RDS Proxy] --> writer[(Aurora writer)]
  writer --> standby[(Aurora replicas, other zones)]
  writer -.->|asynchronous copy| second[(Second region)]
```

### 1,000,000 daily users, 50,000 at once

**Reading is the bulk of the traffic, and it can be cached.** 50,000 people checking every 3 seconds is about 17,000 requests per second. Availability responses allow one second of shared caching, so a CDN answers nearly all of them and the API sees a small, steady trickle. Old counts are safe, because the hold checks again under a lock.

**Writing is limited by the stock.** If all 50,000 people tried to book within a minute, that would be about 830 holds per second, each one a short transaction on different rows. The steps, in the order I would add them:

1. More API containers. They keep no state, and every one of them can run the sweeper safely.
2. RDS Proxy, so more containers do not exhaust the database connections.
3. A "sold out" flag in Redis, to turn buyers away without asking the database.
4. A waiting room for big sales, which lets buyers in at a rate the database can handle.
5. Events split across several databases. A booking never spans two events, so this is a natural place to split.

### Buyers in every country

Pages and availability come from the nearest CDN location. **All bookings for one event go to a single region**, because two regions accepting writes separately could sell the same ticket twice. This rules out stores that settle conflicts by "last write wins", such as DynamoDB global tables in their default mode. A distant buyer pays for one longer round trip on the booking request.

### 99.99% availability

That allows about 52 minutes of downtime a year. If the load balancer, the containers and the database are each 99.99% available, together they reach only about 99.97%, or 2.6 hours a year. **So one region is not enough**, and the design needs three layers:

- **A server or zone fails:** containers run in three zones, and Aurora promotes a replica, typically within a minute. The browser's automatic retries are safe because of the idempotency keys.
- **A region fails:** Aurora Global Database promotes the copy in the second region. The copy is usually about a second behind, so a few recent bookings could be missing. They would be recovered by comparing with the payment provider, where every charge carries its booking id.
- **A release goes wrong:** new versions go to a small share of traffic first and roll back automatically if errors or response times rise. Database changes stay compatible with the previous version.

If bookings are down, browsing should still work from the cache. The payment provider needs a timeout and a circuit breaker, so that its outage does not become ours.

### 95% of booking requests under 500 ms

| Step                                             | Estimate         |
| ------------------------------------------------ | ---------------- |
| Buyer to the event's region and back, worst case | 250 ms           |
| API work                                         | 10 ms            |
| Hold transaction, about eight small queries      | 20 ms            |
| Waiting for a database connection at peak        | 50 ms            |
| **Total**                                        | **about 330 ms** |

What keeps it there: payment is a separate request, buyers never wait for each other's tickets, and the index used to find tickets contains only free ones, so it gets smaller as they sell. I would confirm this with a load test before relying on it.

## Testing

59 tests run in CI. The server tests use a real Postgres, because a mock cannot show whether locking works. They cover:

- the races: buyers against each other, repeated requests, and payment against expiry
- the database constraints on their own, by writing to the tables directly
- payments that are declined, arrive late, or get no answer from the provider
- in the browser app: lost responses, lost races and expired holds

CI also builds the Docker images and checks that the app starts and responds.

## How I used AI

I built this with help from Claude Code.

**My part**

- Choosing the architecture, approach and the scope.
- The constraint that ties a ticket's status to its booking, and the first version of the indexes.
- The hold transaction, including the locking query.
- Reviewing the rest of the code, including idempotency, payment and expiry.

**The AI's part**

- Project setup, Docker and CI.
- The routine schema tables, and tuning the indexes.
- Idempotency, mock payment and expiry code, the UI and the tests.
- First drafts of the design document and this README.

**How the result was checked**

Nothing was trusted because it looked right. My first version of the ticket constraint would have blocked every booking, and running it against real data showed that straight away. The race tests were checked by removing the locks and watching them fail. An early version also sorted tiers "to prevent deadlocks", which turned out to be unnecessary because `SKIP LOCKED` never waits for a ticket, so it was removed.

## What I would do next

- **Load test** the booking path, to replace the estimates above with measurements.
- **Metrics and alerts** on booking success rate, response time and expired holds. Today there are only structured logs.
- **Process refunds.** They are marked in the database, but nothing acts on them yet.
- **Reconcile payments** left unfinished by a crash. The record is saved before charging, so they can be found.
- **Authentication**, and a "My bookings" page. For now a buyer returns to a booking through its link.
