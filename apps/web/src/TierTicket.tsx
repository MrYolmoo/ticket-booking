import type { Tier, TierCode } from '@ticket-booking/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchTickets } from './api.js';
import { formatPrice, formatSeat, pluralize } from './format.js';

const LOW_STOCK = 10;

interface TierTicketProps {
  eventId: number;
  tier: Tier;
  quantity: number;
  canAddMore: boolean;
  disabled: boolean;
  onChange: (quantity: number) => void;
}

/** One tier, drawn as a ticket whose stub holds the quantity picker. */
export function TierTicket(props: TierTicketProps) {
  const { eventId, tier, quantity, canAddMore, disabled, onChange } = props;
  const [showTickets, setShowTickets] = useState(false);
  const soldOut = tier.available === 0;

  return (
    <li className="ticket" data-tier={tier.code} data-sold-out={soldOut}>
      <div className="ticket-body">
        <h2>{tier.name}</h2>
        <p className="ticket-price">{formatPrice(tier.priceCents)}</p>
        <p aria-live="polite">{describeStock(tier.available, quantity)}</p>
        {!soldOut && (
          <button
            className="text-button"
            aria-expanded={showTickets}
            onClick={() => setShowTickets(!showTickets)}
          >
            {showTickets ? 'Hide available tickets' : 'Show available tickets'}
          </button>
        )}
      </div>

      <div className="ticket-stub" role="group" aria-label={`${tier.name} quantity`}>
        <button
          className="step-button"
          aria-label={`Remove one ${tier.name} ticket`}
          disabled={disabled || quantity === 0}
          onClick={() => onChange(quantity - 1)}
        >
          −
        </button>
        <output>{quantity}</output>
        <button
          className="step-button"
          aria-label={`Add one ${tier.name} ticket`}
          disabled={disabled || !canAddMore || quantity >= tier.available}
          onClick={() => onChange(quantity + 1)}
        >
          +
        </button>
      </div>

      {showTickets && !soldOut && <AvailableTickets eventId={eventId} tier={tier.code} />}
    </li>
  );
}

function describeStock(available: number, quantity: number): string {
  if (available === 0) return 'Sold out';
  if (quantity > available) return `Only ${available} left. Reduce your order to continue.`;
  if (available <= LOW_STOCK) return `Only ${available} left`;
  return `${pluralize(available, 'ticket')} available`;
}

function AvailableTickets({ eventId, tier }: { eventId: number; tier: TierCode }) {
  const tickets = useInfiniteQuery({
    queryKey: ['tickets', eventId, tier],
    queryFn: ({ pageParam }) => fetchTickets(eventId, tier, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextAfter,
    refetchInterval: 10_000,
  });

  if (tickets.isPending) return <p className="seat-list">Loading tickets…</p>;
  if (tickets.isError) return <p className="seat-list">The list could not be loaded.</p>;

  return (
    <div className="seat-list">
      <p>You will get the lowest numbers still available when you book.</p>
      <ul className="seats">
        {tickets.data.pages.flatMap((page) =>
          page.tickets.map((ticket) => <li key={ticket.id}>{formatSeat(ticket.seatLabel)}</li>),
        )}
      </ul>
      {tickets.hasNextPage && (
        <button
          className="text-button"
          disabled={tickets.isFetchingNextPage}
          onClick={() => void tickets.fetchNextPage()}
        >
          Show more
        </button>
      )}
    </div>
  );
}
