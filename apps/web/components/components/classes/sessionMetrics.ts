import type { Class, Series } from '@buxa/contracts';
import { formatCampTime } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';

const DAY_MS = 86_400_000;

/** A calendar date ("2027-01-03") read as UTC midnight, so no time zone can move it to another day. */
const calendarDay = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/** "3 Jan – 13 Feb 2027". The year is written once, at the end, when both dates share it. */
export function formatDateRange(startsOn: string | null, endsOn: string | null): string {
  if (!startsOn || !endsOn) {
    return 'Dates not set yet';
  }
  const sameYear = startsOn.slice(0, 4) === endsOn.slice(0, 4);
  const day = (iso: string, withYear: boolean) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' as const } : {}),
    }).format(calendarDay(iso));

  return `${day(startsOn, !sameYear)} – ${day(endsOn, true)}`;
}

/** The session's length in whole weeks, rounding a part week up: 3 Jan to 13 Feb is six weeks. */
export function weeksBetween(startsOn: string | null, endsOn: string | null): number | null {
  if (!startsOn || !endsOn) {
    return null;
  }
  const days = (calendarDay(endsOn).getTime() - calendarDay(startsOn).getTime()) / DAY_MS + 1;

  return days > 0 ? Math.ceil(days / 7) : null;
}

/** One day as "Mon 4 Jan", in camp time. */
export function formatDayLabel(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(instant));
}

/** A day's clock times as "13:00–15:00" (or "1:00 PM–3:00 PM" on the 12-hour clock). */
export function formatTimeRange(startsAt: string, endsAt: string, timeZone: string, clockFormat: ClockFormat): string {
  return `${formatCampTime(startsAt, timeZone, clockFormat)}–${formatCampTime(endsAt, timeZone, clockFormat)}`;
}

/** The youngest and oldest ages across a session's classes, or null when it has none. */
export function sessionAges(series: readonly Pick<Series, 'ageRange'>[]): { min: number; max: number } | null {
  if (series.length === 0) {
    return null;
  }

  return {
    min: Math.min(...series.map(s => s.ageRange.minAge)),
    max: Math.max(...series.map(s => s.ageRange.maxAge)),
  };
}

/** Totals across a session's classes: what the summary cards and the attention card show. */
export function sessionTotals(series: readonly Series[]) {
  const capacity = series.reduce((sum, s) => sum + s.capacity, 0);
  const enrolled = series.reduce((sum, s) => sum + s.seatsTaken, 0);
  const waitlisted = series.reduce((sum, s) => sum + s.waitlisted, 0);

  return {
    capacity,
    enrolled,
    /** Percentage of all places taken, 0 when there are no places. */
    filledPercent: capacity === 0 ? 0 : (enrolled / capacity) * 100,
    waitlisted,
    waitlistedClasses: series.filter(s => s.waitlisted > 0).map(s => s.name),
    withoutInstructor: series.filter(s => s.instructors.length === 0).map(s => s.name),
  };
}

/** The days a class runs (cancelled or not), split into running and cancelled. */
export function dayCounts(days: readonly Class[]): { running: number; cancelled: number } {
  const cancelled = days.filter(d => d.occurrenceStatus === 'cancelled').length;

  return { running: days.length - cancelled, cancelled };
}
