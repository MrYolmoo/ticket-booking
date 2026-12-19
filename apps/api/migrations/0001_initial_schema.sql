CREATE TYPE ticket_tier_code AS ENUM ('VIP', 'FRONT_ROW', 'GA');
CREATE TYPE ticket_status AS ENUM ('AVAILABLE', 'HELD', 'SOLD');
CREATE TYPE booking_status AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED');
CREATE TYPE payment_status AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUND_REQUIRED');

CREATE TABLE events (
  id        integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name      text        NOT NULL,
  venue     text        NOT NULL,
  starts_at timestamptz NOT NULL
);

CREATE TABLE ticket_tiers (
  id          integer          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id    integer          NOT NULL REFERENCES events (id),
  code        ticket_tier_code NOT NULL,
  name        text             NOT NULL,
  -- Integer cents: floating point cannot represent most prices exactly.
  price_cents integer          NOT NULL CHECK (price_cents > 0),
  UNIQUE (event_id, code)
);

CREATE TABLE bookings (
  -- UUID rather than a sequence, so booking ids in URLs cannot be guessed.
  id              uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text           NOT NULL,
  event_id        integer        NOT NULL REFERENCES events (id),
  status          booking_status NOT NULL DEFAULT 'PENDING',
  total_cents     integer        NOT NULL CHECK (total_cents > 0),
  -- The only place the hold expiry is stored; tickets do not keep a copy.
  hold_expires_at timestamptz    NOT NULL,
  created_at      timestamptz    NOT NULL DEFAULT now()
);

CREATE INDEX bookings_user_idx ON bookings (user_id, created_at DESC);
-- Lets the sweeper find expired holds without reading finished bookings.
CREATE INDEX bookings_pending_expiry_idx ON bookings (hold_expires_at) WHERE status = 'PENDING';

CREATE TABLE tickets (
  id         integer       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tier_id    integer       NOT NULL REFERENCES ticket_tiers (id),
  seat_label text          NOT NULL,
  status     ticket_status NOT NULL DEFAULT 'AVAILABLE',
  -- A single column, so a ticket can belong to at most one booking.
  booking_id uuid          REFERENCES bookings (id),
  UNIQUE (tier_id, seat_label),
  -- Both true or both false: a free ticket has no booking, and a held or sold
  -- ticket always has one.
  CONSTRAINT tickets_status_matches_booking CHECK ((status = 'AVAILABLE') = (booking_id IS NULL))
);

-- Holds only free tickets, already in id order, so a hold for N tickets reads
-- about N entries instead of every ticket in the tier.
CREATE INDEX tickets_available_idx ON tickets (tier_id, id) WHERE status = 'AVAILABLE';

CREATE INDEX tickets_booking_id_idx ON tickets (booking_id);

CREATE TABLE booking_items (
  booking_id       uuid    NOT NULL REFERENCES bookings (id),
  tier_id          integer NOT NULL REFERENCES ticket_tiers (id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  -- Price at booking time, so later price changes do not alter past bookings.
  unit_price_cents integer NOT NULL CHECK (unit_price_cents > 0),
  PRIMARY KEY (booking_id, tier_id)
);

CREATE TABLE payments (
  id           uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  -- UNIQUE: two concurrent pay requests cannot both charge the same booking.
  booking_id   uuid           NOT NULL UNIQUE REFERENCES bookings (id),
  status       payment_status NOT NULL DEFAULT 'PENDING',
  provider_ref text,
  created_at   timestamptz    NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_keys (
  user_id      text        NOT NULL,
  key          text        NOT NULL,
  -- Detects a key reused with a different request body.
  request_hash text        NOT NULL,
  -- Checked at commit: the key is claimed first, so a concurrent duplicate
  -- waits here, and the booking row is inserted later in the same transaction.
  booking_id   uuid        NOT NULL REFERENCES bookings (id) DEFERRABLE INITIALLY DEFERRED,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
