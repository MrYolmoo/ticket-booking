import type { Booking, PaymentOutcome, UserId } from '@ticket-booking/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, fetchBooking, payBooking } from './api.js';
import { formatPrice, formatSeat, pluralize, TIER_NAMES } from './format.js';
import { useSecondsLeft } from './useSecondsLeft.js';

export function BookingPage({ userId }: { userId: UserId }) {
  const { bookingId = '' } = useParams();
  const query = useQuery({
    queryKey: ['booking', userId, bookingId],
    queryFn: () => fetchBooking(userId, bookingId),
  });

  if (query.isPending) return <main className="notice">Loading your booking…</main>;
  if (query.isError) {
    return (
      <Outcome title="Booking not found">
        <p>It may belong to a different user, or the address may be wrong.</p>
      </Outcome>
    );
  }

  const { booking, clockOffsetMs } = query.data;
  switch (booking.status) {
    case 'PENDING':
      return <Checkout booking={booking} clockOffsetMs={clockOffsetMs} userId={userId} />;
    case 'CONFIRMED':
      return <Confirmation booking={booking} />;
    case 'FAILED':
      return (
        <Outcome title="Payment declined">
          <p>You have not been charged, and the tickets are back on sale.</p>
        </Outcome>
      );
    case 'EXPIRED':
      return <HoldExpired />;
  }
}

interface CheckoutProps {
  booking: Booking;
  clockOffsetMs: number;
  userId: UserId;
}

function Checkout({ booking, clockOffsetMs, userId }: CheckoutProps) {
  const queryClient = useQueryClient();
  const secondsLeft = useSecondsLeft(booking.holdExpiresAt, clockOffsetMs);

  const payment = useMutation({
    mutationFn: (outcome: PaymentOutcome) => payBooking(userId, booking.id, outcome),
    // Success, declined and expired are all recorded on the booking, so reloading
    // it shows the right screen for each. Waiting keeps the button disabled.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['booking', userId, booking.id] }),
  });

  // A payment already on its way may still succeed, so wait for its answer.
  if (secondsLeft === 0 && !payment.isPending) return <HoldExpired />;

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, '0');

  return (
    <main className="checkout">
      <div>
        <h1>Your tickets are held</h1>
        <p>Pay before the time runs out, or they go back on sale.</p>
        <p className="countdown" role="timer">
          {minutes}:{seconds}
        </p>
      </div>

      <section className="receipt" aria-label="Order summary">
        <ul>
          {booking.items.map(({ tier, quantity, unitPriceCents }) => (
            <li key={tier} className="receipt-line">
              <span>
                {quantity} × {TIER_NAMES[tier]}
                <small>
                  Ticket{' '}
                  {booking.tickets
                    .filter((ticket) => ticket.tier === tier)
                    .map((ticket) => formatSeat(ticket.seatLabel))
                    .join(', ')}
                </small>
              </span>
              <span>{formatPrice(quantity * unitPriceCents)}</span>
            </li>
          ))}
          <li className="receipt-line receipt-total">
            <span>Total</span>
            <span>{formatPrice(booking.totalCents)}</span>
          </li>
        </ul>

        {payment.isError && !(payment.error instanceof ApiError) && (
          <p role="alert">
            The payment did not go through. Try again; you will not be charged twice.
          </p>
        )}

        <button
          className="button"
          disabled={payment.isPending}
          onClick={() => payment.mutate('success')}
        >
          {payment.isPending ? 'Paying…' : `Pay ${formatPrice(booking.totalCents)}`}
        </button>
        <button
          className="text-button"
          disabled={payment.isPending}
          onClick={() => payment.mutate('decline')}
        >
          Simulate a declined card
        </button>
        <small>This is a demo. No real payment is taken.</small>
      </section>
    </main>
  );
}

function Confirmation({ booking }: { booking: Booking }) {
  return (
    <Outcome title="You’re going">
      <p>
        {pluralize(booking.tickets.length, 'ticket')} booked, {formatPrice(booking.totalCents)}{' '}
        paid.
      </p>
      <ul className="booked-tickets">
        {booking.tickets.map((ticket) => (
          <li key={ticket.id} className="booked-ticket" data-tier={ticket.tier}>
            <span>{TIER_NAMES[ticket.tier]}</span>
            <strong>{formatSeat(ticket.seatLabel)}</strong>
          </li>
        ))}
      </ul>
    </Outcome>
  );
}

function HoldExpired() {
  return (
    <Outcome title="Your hold ran out">
      <p>
        The tickets are back on sale. If a payment went through after the time ran out, it is marked
        for a refund.
      </p>
    </Outcome>
  );
}

function Outcome({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="outcome">
      <div role="status">
        <h1>{title}</h1>
        {children}
      </div>
      <Link to="/" className="button">
        Back to tickets
      </Link>
    </main>
  );
}
