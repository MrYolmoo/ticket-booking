import type { TierCode } from '@ticket-booking/shared';

// Every price is in USD, formatted the same way for everyone.
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  trailingZeroDisplay: 'stripIfInteger',
});

export const formatPrice = (cents: number) => usd.format(cents / 100);

// Dates follow the viewer's own language and time zone, and name the zone.
const dateTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

export const TIER_NAMES: Record<TierCode, string> = {
  VIP: 'VIP',
  FRONT_ROW: 'Front Row',
  GA: 'General Admission',
};

/** "FRONT_ROW-0042" becomes "42". */
export const formatSeat = (seatLabel: string) => String(Number(seatLabel.split('-').at(-1)));

export const pluralize = (count: number, noun: string) =>
  `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;
