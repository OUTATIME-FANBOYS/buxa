/**
 * Camp-time labels for the home screens. A camp day (`YYYY-MM-DD`) is a calendar day, so it is formatted in UTC, which never shifts
 * it. An instant (an ISO time) is formatted in the camp's own zone, never the browser's.
 */

const DAY_LABEL = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "Mon 4 Jan" for a camp day. */
export function campDayLabel(day: string): string {
  return DAY_LABEL.format(new Date(`${day}T00:00:00Z`));
}

/** "Tue 5 Jan" for an instant, in the camp's zone. */
export function campInstantDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(
    new Date(iso),
  );
}

/** "10:25" for an instant, in the camp's zone. */
export function campInstantTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(
    new Date(iso),
  );
}

/** Whole camp days from `from` to `to` (a calendar step). Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);

  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}
