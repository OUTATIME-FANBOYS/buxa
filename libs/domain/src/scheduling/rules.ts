import { intersectInterval, MS_PER_HOUR, type Interval } from './interval';

/** One use of a resource (a staff member, a room, a canoe) for a stretch of time. */
export interface SchedulingBooking {
  id: string;
  subjectId: string;
  interval: Interval;
}

/**
 * A camp rule, as plain data so it can be stored per camp. `working-hours` and `rest-period` apply to every subject in the bookings
 * passed in (the staff members). `opening-hours` applies to one resource, and `windows` are its opening windows (one per day).
 */
export type SchedulingRule =
  | { kind: 'working-hours'; maxHours: number }
  | { kind: 'rest-period'; minHours: number }
  | { kind: 'opening-hours'; subjectId: string; windows: readonly Interval[] };

export type RuleKind = SchedulingRule['kind'];

/** A breach of a rule. `interval` is the day (working hours), the gap or overlap between two bookings (rest), or the booking (opening). */
export interface RuleViolation {
  kind: RuleKind;
  subjectId: string;
  bookingIds: string[];
  interval: Interval;
}

/** `days` are the camp days as instants, supplied by the caller so the domain stays zone-free. Each is [start, end). */
export interface RuleContext {
  days: readonly Interval[];
}

function groupBySubject(bookings: readonly SchedulingBooking[]): Map<string, SchedulingBooking[]> {
  const groups = new Map<string, SchedulingBooking[]>();

  for (const booking of bookings) {
    const group = groups.get(booking.subjectId) ?? [];

    group.push(booking);
    groups.set(booking.subjectId, group);
  }

  return groups;
}

/**
 * Hours per camp day. A booking is counted only for the part that falls inside each day, so one that crosses midnight counts on both
 * days. Exactly the limit is allowed; more is reported.
 */
function checkWorkingHours(
  maxHours: number,
  bookings: readonly SchedulingBooking[],
  days: readonly Interval[],
): RuleViolation[] {
  const limit = maxHours * MS_PER_HOUR;
  const violations: RuleViolation[] = [];

  for (const [subjectId, own] of groupBySubject(bookings)) {
    for (const day of days) {
      const inDay = own.flatMap(booking => {
        const part = intersectInterval(booking.interval, day);

        return part ? [{ id: booking.id, ms: part.end - part.start }] : [];
      });
      const total = inDay.reduce((sum, part) => sum + part.ms, 0);

      if (total > limit) {
        violations.push({ kind: 'working-hours', subjectId, bookingIds: inDay.map(part => part.id), interval: day });
      }
    }
  }

  return violations;
}

/**
 * Time between the end of one booking and the start of the next. Each booking is compared with the one that ends latest before it
 * starts, which is the binding one, so no gap is missed. Overlapping bookings leave no rest at all and are reported too.
 * Exactly the minimum is allowed.
 */
function checkRestPeriod(minHours: number, bookings: readonly SchedulingBooking[]): RuleViolation[] {
  const minimum = minHours * MS_PER_HOUR;
  const violations: RuleViolation[] = [];

  for (const [subjectId, own] of groupBySubject(bookings)) {
    const ordered = [...own].sort((a, b) => a.interval.start - b.interval.start || a.interval.end - b.interval.end);
    let latestEnding: SchedulingBooking | null = null;

    for (const booking of ordered) {
      if (latestEnding !== null && booking.interval.start - latestEnding.interval.end < minimum) {
        violations.push({
          kind: 'rest-period',
          subjectId,
          bookingIds: [latestEnding.id, booking.id],
          interval: {
            start: Math.min(latestEnding.interval.end, booking.interval.start),
            end: Math.max(latestEnding.interval.end, booking.interval.start),
          },
        });
      }

      if (latestEnding === null || booking.interval.end > latestEnding.interval.end) {
        latestEnding = booking;
      }
    }
  }

  return violations;
}

/** A booking must lie entirely inside one of the resource's opening windows. Touching the opening or closing instant is allowed. */
function checkOpeningHours(
  subjectId: string,
  windows: readonly Interval[],
  bookings: readonly SchedulingBooking[],
): RuleViolation[] {
  return bookings
    .filter(booking => booking.subjectId === subjectId)
    .filter(booking => !windows.some(w => w.start <= booking.interval.start && booking.interval.end <= w.end))
    .map(booking => ({ kind: 'opening-hours', subjectId, bookingIds: [booking.id], interval: booking.interval }));
}

/** Every breach of every rule, in rule order. An empty list means the bookings keep to all the rules. */
export function checkRules(
  rules: readonly SchedulingRule[],
  bookings: readonly SchedulingBooking[],
  context: RuleContext,
): RuleViolation[] {
  return rules.flatMap(rule => {
    switch (rule.kind) {
      case 'working-hours':
        return checkWorkingHours(rule.maxHours, bookings, context.days);
      case 'rest-period':
        return checkRestPeriod(rule.minHours, bookings);
      case 'opening-hours':
        return checkOpeningHours(rule.subjectId, rule.windows, bookings);
    }
  });
}
