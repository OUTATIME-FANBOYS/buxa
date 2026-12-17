/*
 * The instructor access window (docs/ROLES.md): an instructor may reach a class on a day when the day is inside the instructor's own
 * dates for that class, and the class runs on that weekday. Pure: the caller passes the day ("today" in the camp's zone), so no
 * clock is read here.
 */
import type { LocalDate } from '../people/localDate';

/** One instructor's own dates for a class assignment. A null date means no limit on that side. */
export interface AssignmentWindow {
  readonly startsOn: LocalDate | null;
  readonly endsOn: LocalDate | null;
}

/** ISO weekday of a `YYYY-MM-DD` day: 1 for Monday to 7 for Sunday. Date.UTC is calendar arithmetic only (no zone, no clock). */
export function isoWeekday(day: LocalDate): number {
  const [y, m, d] = day.split('-').map(Number);
  const daysSinceEpoch = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);

  // 1970-01-01 was a Thursday (ISO 4).
  return ((((daysSinceEpoch + 3) % 7) + 7) % 7) + 1;
}

/** True when `day` is inside the assignment's dates and the class runs on that weekday. */
export function isInWindow(day: LocalDate, assignment: AssignmentWindow, classWeekdays: readonly number[]): boolean {
  if (assignment.startsOn !== null && day < assignment.startsOn) {
    return false;
  }
  if (assignment.endsOn !== null && day > assignment.endsOn) {
    return false;
  }

  return classWeekdays.includes(isoWeekday(day));
}
