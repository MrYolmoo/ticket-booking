import type { Booking, EventDetail } from '@ticket-booking/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { isRetryable } from '../src/api.js';

const BOOKING_ID = '7d3f0f4e-5a44-4c39-9d0c-0e3a52f6a001';

const event: EventDetail = {
  id: 1,
  name: 'Test Concert',
  venue: 'Test Venue',
  startsAt: '2030-01-01T20:00:00.000Z',
  tiers: [{ code: 'VIP', name: 'VIP', priceCents: 100_00, available: 5 }],
};

const booking = (overrides: Partial<Booking> = {}): Booking => ({
  id: BOOKING_ID,
  eventId: 1,
  status: 'PENDING',
  totalCents: 100_00,
  holdExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  items: [{ tier: 'VIP', quantity: 1, unitPriceCents: 100_00 }],
  tickets: [{ id: 1, tier: 'VIP', seatLabel: 'VIP-0001' }],
  ...overrides,
});

const soldOut = () =>
  Response.json(
    { error: { code: 'INSUFFICIENT_INVENTORY', message: 'Not enough VIP tickets available' } },
    { status: 409 },
  );

/** Answers POST /api/bookings. Each test sets its own, and can read the keys it was sent. */
const createBooking = vi.fn<(idempotencyKey: string | null) => Response>();
let currentBooking: Booking;

beforeEach(() => {
  currentBooking = booking();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'POST')
      return createBooking(new Headers(init.headers).get('idempotency-key'));
    if (url === '/api/events') return Response.json([event]);
    if (url === '/api/events/1') return Response.json(event);
    return Response.json(currentBooking, { headers: { date: new Date().toUTCString() } });
  });
});

afterEach(() => {
  cleanup();
  createBooking.mockReset();
  vi.unstubAllGlobals();
});

function open(path = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: isRetryable, retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const addVip = () => screen.findByRole('button', { name: 'Add one VIP ticket' });
const holdTickets = () => screen.findByRole('button', { name: 'Hold tickets' });

it('retries a lost request with the same key, so the buyer is not booked twice', async () => {
  createBooking
    .mockImplementationOnce(() => {
      throw new TypeError('Failed to fetch');
    })
    .mockImplementation(() => Response.json(booking(), { status: 201 }));
  const user = open();

  await user.click(await addVip());
  await user.click(await holdTickets());

  await screen.findByRole('heading', { name: 'Your tickets are held' });
  const keys = createBooking.mock.calls.map(([key]) => key);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

it('explains a lost race, and uses a new key once the order changes', async () => {
  createBooking.mockImplementation(soldOut);
  const user = open();

  await user.click(await addVip());
  await user.click(await holdTickets());
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Not enough VIP tickets available',
  );
  // The API gave a clear answer, so it must not be asked again automatically.
  expect(createBooking).toHaveBeenCalledTimes(1);

  await user.click(await addVip());
  await user.click(await holdTickets());
  await screen.findByRole('alert');

  const [first, second] = createBooking.mock.calls.map(([key]) => key);
  expect(second).not.toBe(first);
});

it('stops offering payment once the hold has run out, before the server marks it expired', async () => {
  currentBooking = booking({ holdExpiresAt: new Date(Date.now() - 1_000).toISOString() });
  open(`/bookings/${BOOKING_ID}`);

  await screen.findByRole('heading', { name: 'Your hold ran out' });
  expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull();
});
