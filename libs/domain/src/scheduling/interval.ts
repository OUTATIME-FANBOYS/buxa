import { overlaps, type Span } from '../classes/interval';

/**
 * A stretch of time on epoch milliseconds, half-open: [start, end). Intervals are instants, so a booking that crosses midnight or a
 * daylight-saving change needs no special case, and no zone is needed here.
 */
export interface Interval {
  start: number;
  end: number;
}

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;

/** True when both ends are finite instants and the end is after the start. */
export function isValidInterval(i: Interval): boolean {
  return Number.isFinite(i.start) && Number.isFinite(i.end) && i.start < i.end;
}

function toSpan(i: Interval): Span {
  return { startsAt: new Date(i.start).toISOString(), endsAt: new Date(i.end).toISOString() };
}

/**
 * Half-open overlap. Uses the one overlap rule in `classes/interval`, so touching intervals (one ends where the other starts) do not
 * overlap, while nested and crossing intervals do. Both intervals must be finite instants (see `isValidInterval`).
 */
export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return overlaps(toSpan(a), toSpan(b));
}

/** The part of `a` that is also in `b`, or null when they do not share any time. */
export function intersectInterval(a: Interval, b: Interval): Interval | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);

  return start < end ? { start, end } : null;
}
