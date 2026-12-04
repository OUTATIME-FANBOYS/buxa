import { addCalendarDays, wallTimeToInstant } from '@buxa/shared';

/** The most days a bookings page shows at once. A longer range is cut short, so one page stays small. */
export const MAX_RANGE_DAYS = 62;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The days the bookings page shows, from the address (`from` and `to`, camp days). Missing or bad values fall back to today and the
 * six days after it; a `to` before `from` is ignored; a span longer than MAX_RANGE_DAYS is cut to it.
 */
export function dayRange(input: { from?: string; to?: string }, today: string): { from: string; to: string } {
  const from = input.from !== undefined && DAY.test(input.from) ? input.from : today;
  const requestedTo =
    input.to !== undefined && DAY.test(input.to) && input.to >= from ? input.to : addCalendarDays(from, 6);
  const longest = addCalendarDays(from, MAX_RANGE_DAYS - 1);

  return { from, to: requestedTo > longest ? longest : requestedTo };
}

/** The instant a camp day starts in `timeZone`. A midnight that a clock change skips starts at one o'clock instead. */
export function dayStart(day: string, timeZone: string): string {
  return (
    wallTimeToInstant(`${day}T00:00`, timeZone) ?? wallTimeToInstant(`${day}T01:00`, timeZone) ?? `${day}T00:00:00.000Z`
  );
}

/** The half-open instants (start inclusive, end exclusive) that cover camp days `from` to `to` inclusive. */
export function dayRangeInstants(range: { from: string; to: string }, timeZone: string): { from: string; to: string } {
  return { from: dayStart(range.from, timeZone), to: dayStart(addCalendarDays(range.to, 1), timeZone) };
}
