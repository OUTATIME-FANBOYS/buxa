import {
  checkRules,
  findCapacityConflicts,
  toLocalDate,
  type CapacityConflict,
  type Interval,
  type LocalDate,
  type PoolBooking,
  type RuleViolation,
  type SchedulingBooking,
  type SchedulingRule,
} from '@buxa/domain';
import type { Booking, Resource, Rule } from '@buxa/contracts';
import { localDayStart, nextLocalDay } from '../shared/campDay';
import type { BookingDecision, BookingFacts, NewBooking } from './SchedulingRepository';

/*
 * The pure parts of booking: converting stored times to domain intervals, finding the camp days a booking touches, the capacity
 * check, and the rule decision. The repositories call these inside their transaction, so the adapters agree by construction.
 */

/** The instants of a booking, as the domain's half-open interval. */
export function intervalOf(booking: { startsAt: string; endsAt: string }): Interval {
  return { start: Date.parse(booking.startsAt), end: Date.parse(booking.endsAt) };
}

/**
 * The camp days (in the camp's zone) that the intervals touch, as intervals of instants. A booking that crosses midnight appears on
 * both days, and a booking that ends exactly at midnight does not touch the next day.
 */
export function campDaysCovering(intervals: readonly Interval[], timeZone: string): Interval[] {
  const days = new Set<LocalDate>();

  for (const interval of intervals) {
    const last = toLocalDate(new Date(interval.end - 1), timeZone);
    let day = toLocalDate(new Date(interval.start), timeZone);

    while (day <= last) {
      days.add(day);
      day = nextLocalDay(day);
    }
  }

  return [...days].sort().map(day => ({
    start: Date.parse(localDayStart(day, timeZone)),
    end: Date.parse(localDayStart(nextLocalDay(day), timeZone)),
  }));
}

/**
 * The capacity conflicts that the new booking takes part in, given the pool's other overlapping bookings. The pool's units are the
 * capacity; only spans that contain the new booking count, so an old over-capacity span does not block an unrelated booking.
 */
export function capacityConflictsFor(
  pool: Resource,
  poolBookings: readonly Booking[],
  booking: NewBooking,
): CapacityConflict[] {
  const others: PoolBooking[] = poolBookings.map(existing => ({
    id: existing.id,
    poolId: pool.id,
    quantity: existing.quantity,
    interval: intervalOf(existing),
  }));
  const candidate: PoolBooking = {
    id: booking.id,
    poolId: pool.id,
    quantity: booking.quantity,
    interval: intervalOf(booking),
  };

  return findCapacityConflicts([{ id: pool.id, quantity: pool.units }], [...others, candidate]).filter(conflict =>
    conflict.bookingIds.includes(booking.id),
  );
}

/**
 * The rule decision for one new booking. Working hours and rest apply to the person named on the booking; opening hours apply to
 * the pool (the rule's subjectId is the pool). A breach that involves the new booking is refused unless a reason was given, in
 * which case the booking goes ahead and the reason is stored with it.
 */
export function decideBooking(
  booking: NewBooking,
  facts: BookingFacts,
  rules: readonly Rule[],
  timeZone: string,
): BookingDecision {
  const interval = intervalOf(booking);
  const violations: RuleViolation[] = [];

  if (booking.personId !== undefined) {
    const personId = booking.personId;
    const staffRules = rules.filter(rule => rule.kind !== 'opening-hours') as SchedulingRule[];
    const own: SchedulingBooking[] = [
      ...facts.personBookings.map(existing => ({
        id: existing.id,
        subjectId: personId,
        interval: intervalOf(existing),
      })),
      { id: booking.id, subjectId: personId, interval },
    ];
    const days = campDaysCovering(
      own.map(entry => entry.interval),
      timeZone,
    );
    violations.push(
      ...checkRules(staffRules, own, { days }).filter(violation => violation.bookingIds.includes(booking.id)),
    );
  }

  const openingRules = rules.filter(
    (rule): rule is Extract<Rule, { kind: 'opening-hours' }> =>
      rule.kind === 'opening-hours' && rule.subjectId === facts.pool.id,
  );
  violations.push(
    ...checkRules(openingRules, [{ id: booking.id, subjectId: facts.pool.id, interval }], {
      days: campDaysCovering([interval], timeZone),
    }),
  );

  if (violations.length === 0) {
    return { kind: 'allow', overrodeRules: false };
  }
  if (booking.reason !== undefined && booking.reason.length > 0) {
    return { kind: 'allow', overrodeRules: true };
  }

  return { kind: 'refuse', violations };
}
