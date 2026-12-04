import type { Booking } from '@buxa/contracts';
import { bookingLabel, formatCampDateTime, type BookingSpan } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import type { BookingRow } from '@/components/components/scheduling';

/** Names for the ids a booking carries: the resource and the person it is for. */
export interface BookingNames {
  poolName: ReadonlyMap<string, string>;
  personName: ReadonlyMap<string, string>;
}

const personOf = (booking: Booking, names: BookingNames): string | null =>
  booking.personId === undefined ? null : (names.personName.get(booking.personId) ?? null);

/** The bookings as the list shows them, in the camp's time. */
export function toBookingRows(
  bookings: readonly Booking[],
  names: BookingNames,
  timeZone: string,
  clockFormat: ClockFormat,
): BookingRow[] {
  return bookings.map(booking => ({
    id: booking.id,
    resource: names.poolName.get(booking.poolId) ?? 'Unknown resource',
    starts: formatCampDateTime(booking.startsAt, timeZone, clockFormat),
    ends: formatCampDateTime(booking.endsAt, timeZone, clockFormat),
    units: booking.quantity,
    forName: personOf(booking, names) ?? 'No one',
    reason: booking.reason ?? null,
  }));
}

/** The bookings as the clash preview checks them: each carries the label a clash names it by. */
export function toBookingSpans(
  bookings: readonly Booking[],
  names: BookingNames,
  timeZone: string,
  clockFormat: ClockFormat,
): BookingSpan[] {
  return bookings.map(booking => ({
    id: booking.id,
    poolId: booking.poolId,
    quantity: booking.quantity,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    label: bookingLabel(
      {
        quantity: booking.quantity,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        personName: personOf(booking, names),
      },
      timeZone,
      clockFormat,
    ),
  }));
}
