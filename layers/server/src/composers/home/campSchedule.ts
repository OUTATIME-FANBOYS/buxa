import { toLocalDate, type LocalDate } from '@buxa/domain';
import type { HomeClass } from '@buxa/shared/home/homeData';

/**
 * Camp time for home screens. The server converts an instant to a camp-local day once, here, with the camp's own zone. Never the
 * server's zone and never the browser's: a class at 09:00 in the camp stays on the camp's day for a viewer anywhere.
 */

/** The camp-local day an instant falls on, in the camp's zone. */
export function campDayOf(startsAt: string, timeZone: string): LocalDate {
  return toLocalDate(new Date(startsAt), timeZone);
}

/** The classes whose camp-local day is in `[from, from + days)`, earliest first. `from` is a camp-local day. */
export function classesOnCampDays<T extends HomeClass>(
  classes: readonly T[],
  from: LocalDate,
  days: number,
  timeZone: string,
): T[] {
  const to = addCampDays(from, days);

  return classes
    .filter(c => {
      const day = campDayOf(c.startsAt, timeZone);

      return day >= from && day < to;
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

/** The earliest class whose camp-local day is after `today`, or null. */
export function nextClassAfter<T extends HomeClass>(
  classes: readonly T[],
  today: LocalDate,
  timeZone: string,
): T | null {
  const later = classes.filter(c => campDayOf(c.startsAt, timeZone) > today);

  return later.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null;
}

/** A camp-local day `n` days later (a calendar step, no zone involved). */
export function addCampDays(day: LocalDate, n: number): LocalDate {
  const [y, m, d] = day.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Whole years between a date of birth (`YYYY-MM-DD`) and a camp-local day. A birthday counts on the day itself. */
export function ageOn(dateOfBirth: string, today: LocalDate): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const hadBirthday = tm > bm || (tm === bm && td >= bd);

  return ty - by - (hadBirthday ? 0 : 1);
}
