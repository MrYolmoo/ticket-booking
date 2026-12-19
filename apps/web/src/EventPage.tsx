import {
  MAX_TICKETS_PER_BOOKING,
  type EventDetail,
  type TierCode,
  type UserId,
} from '@ticket-booking/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, createBooking, fetchEvent, fetchEvents } from './api.js';
import { formatDateTime, formatPrice, pluralize } from './format.js';
import { TierTicket } from './TierTicket.js';

const POLL_INTERVAL_MS = 3_000;

/** Shows the next event. A catalog page could list them all; the demo has one. */
export function EventPage({ userId }: { userId: UserId }) {
  const events = useQuery({ queryKey: ['events'], queryFn: fetchEvents });
  const eventId = events.data?.[0]?.id;

  const event = useQuery({
    queryKey: ['event', eventId],
    queryFn: () => fetchEvent(eventId!),
    enabled: eventId !== undefined,
    refetchInterval: POLL_INTERVAL_MS,
  });

  if (event.data) return <EventDetails event={event.data} userId={userId} />;

  if (events.isError || event.isError) {
    return (
      <main className="notice">
        <p role="alert">Tickets could not be loaded. Check your connection and try again.</p>
        <button
          className="button"
          onClick={() => void (events.isError ? events.refetch() : event.refetch())}
        >
          Try again
        </button>
      </main>
    );
  }
  if (events.data?.length === 0) {
    return <main className="notice">No concerts are on sale right now.</main>;
  }
  return <main className="notice">Loading tickets…</main>;
}

type Quantities = Record<TierCode, number>;
const NOTHING_SELECTED: Quantities = { VIP: 0, FRONT_ROW: 0, GA: 0 };

function EventDetails({ event, userId }: { event: EventDetail; userId: UserId }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [quantities, setQuantities] = useState(NOTHING_SELECTED);

  // One key per order. Double-clicks and retries reuse it, so the API returns the
  // same booking; changing the order makes a new key, because it is a new request.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const booking = useMutation({
    mutationFn: () =>
      createBooking(userId, idempotencyKey, {
        eventId: event.id,
        items: event.tiers
          .map(({ code }) => ({ tier: code, quantity: quantities[code] }))
          .filter(({ quantity }) => quantity > 0),
      }),
    onSuccess: ({ id }) => navigate(`/bookings/${id}`),
    // Most likely someone else got there first, so show what is left.
    onError: () => queryClient.invalidateQueries({ queryKey: ['event', event.id] }),
  });

  const changeQuantity = (tier: TierCode, quantity: number) => {
    setQuantities((current) => ({ ...current, [tier]: quantity }));
    setIdempotencyKey(crypto.randomUUID());
    booking.reset();
  };

  const count = event.tiers.reduce((sum, { code }) => sum + quantities[code], 0);
  const totalCents = event.tiers.reduce(
    (sum, { code, priceCents }) => sum + priceCents * quantities[code],
    0,
  );
  const exceedsStock = event.tiers.some(({ code, available }) => quantities[code] > available);

  return (
    <main>
      <div className="event-intro">
        <h1>{event.name}</h1>
        <p>{event.venue}</p>
        <p>
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
        </p>
      </div>

      <ul className="tiers">
        {event.tiers.map((tier) => (
          <TierTicket
            key={tier.code}
            eventId={event.id}
            tier={tier}
            quantity={quantities[tier.code]}
            canAddMore={count < MAX_TICKETS_PER_BOOKING}
            disabled={booking.isPending}
            onChange={(quantity) => changeQuantity(tier.code, quantity)}
          />
        ))}
      </ul>

      <section className="order-bar" aria-label="Your order">
        <div>
          <p className="order-total" aria-live="polite">
            {count === 0
              ? 'Choose your tickets'
              : `${pluralize(count, 'ticket')}, ${formatPrice(totalCents)}`}
          </p>
          {booking.isError ? (
            <p role="alert">
              {booking.error instanceof ApiError
                ? `${booking.error.message}. Change your order or try again.`
                : 'The booking did not go through. Try again; you will not be booked twice.'}
            </p>
          ) : (
            <p>Up to {MAX_TICKETS_PER_BOOKING} tickets, prices in USD</p>
          )}
        </div>
        <button
          className="button"
          disabled={count === 0 || exceedsStock || booking.isPending}
          onClick={() => booking.mutate()}
        >
          {booking.isPending ? 'Holding tickets…' : 'Hold tickets'}
        </button>
      </section>
    </main>
  );
}
