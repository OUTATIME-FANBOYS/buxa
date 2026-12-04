import { intersectInterval, intervalsOverlap, peakUsage, type Interval, type PoolBooking } from '@buxa/domain';

/*
 * The booking form's clash preview. It is for display only: the server decides on save and checks every booking again. It uses the
 * same half-open rule as the domain, so bookings that only touch do not clash.
 */

/** A booking as the form shows it: which pool, how many units, when, and the name the screen gives it. */
export interface BookingSpan {
  id: string;
  poolId: string;
  quantity: number;
  startsAt: string;
  endsAt: string;
  /** How the booking is named in a clash, for example "Rosa Delgado, 3 units, 09:00 to 11:00". */
  label: string;
}

/** The candidate booking the person is filling in. */
export interface CandidateSpan {
  poolId: string;
  quantity: number;
  startsAt: string;
  endsAt: string;
}

export interface ClashCheck {
  /** Units of the pool free for the whole of the candidate's time. Never negative. */
  remaining: number;
  /** True when the candidate would take the pool over its units. */
  overCapacity: boolean;
  /** The bookings of the pool that overlap the candidate's time, when it is over capacity. */
  clashing: BookingSpan[];
}

const toInterval = (startsAt: string, endsAt: string): Interval => ({
  start: Date.parse(startsAt),
  end: Date.parse(endsAt),
});

/**
 * Checks a candidate booking against a pool's bookings. Returns null when the candidate is not complete enough to check (no pool,
 * a missing or inverted time, or no units), so the form can say what is missing instead.
 */
export function checkPoolSpan(
  units: number,
  bookings: readonly BookingSpan[],
  candidate: CandidateSpan,
): ClashCheck | null {
  if (candidate.poolId === '' || !(candidate.quantity > 0) || !(units > 0)) {
    return null;
  }
  const span = toInterval(candidate.startsAt, candidate.endsAt);
  if (!(span.end > span.start)) {
    return null;
  }

  const overlapping = bookings.filter(
    booking =>
      booking.poolId === candidate.poolId && intervalsOverlap(toInterval(booking.startsAt, booking.endsAt), span),
  );
  // Only the part of each booking inside the candidate's time counts, so a busy hour outside it does not reduce what is free.
  const clipped: PoolBooking[] = overlapping.map(booking => ({
    id: booking.id,
    poolId: booking.poolId,
    quantity: booking.quantity,
    interval: intersectInterval(toInterval(booking.startsAt, booking.endsAt), span) ?? span,
  }));
  const busy = peakUsage(candidate.poolId, clipped);
  const overCapacity = busy + candidate.quantity > units;

  return {
    remaining: Math.max(0, units - busy),
    overCapacity,
    clashing: overCapacity ? overlapping : [],
  };
}
