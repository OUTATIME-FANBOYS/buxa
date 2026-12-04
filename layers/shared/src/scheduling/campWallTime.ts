import { toLocalDate, type LocalDate } from '@buxa/domain';

/*
 * Camp wall-clock times for scheduling. A booking is typed as a date and time in the camp's zone (YYYY-MM-DDTHH:MM) and stored as
 * an instant. The conversion is pure (Intl only), so the server composers and the client clash preview agree by construction.
 */

const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The zone's offset from UTC at `ms`, in milliseconds (wall clock in the zone, read as if it were UTC, minus `ms`). */
export function zoneOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms));
  const value = (type: string): number => Number(parts.find(part => part.type === type)?.value);
  const wall = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );

  return wall - Math.floor(ms / 1000) * 1000;
}

/**
 * The instant (ISO, UTC) at which the camp wall time `value` (YYYY-MM-DDTHH:MM) happens in `timeZone`. Null when it is not a real
 * time: a time that a clock change skips is refused rather than saved as a different time. A time that happens twice (clocks going
 * back) is read as its first occurrence, as the browser's own local time input reads it.
 */
export function wallTimeToInstant(value: string, timeZone: string): string | null {
  const match = WALL_TIME.exec(value.trim());
  if (!match) {
    return null;
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // The offset on either side of a clock change can differ, so both neighbouring days are tried.
  const valid = [wall - zoneOffsetMs(wall - DAY_MS, timeZone), wall - zoneOffsetMs(wall + DAY_MS, timeZone)]
    .map(ms => new Date(ms).toISOString())
    .filter(instant => instantToWallTime(instant, timeZone) === value.trim())
    .sort();

  return valid[0] ?? null;
}

/** The camp wall time (YYYY-MM-DDTHH:MM) of an instant in `timeZone`: the value a date-time input shows. */
export function instantToWallTime(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find(part => part.type === type)?.value ?? '';

  return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}`;
}

/** The camp day (YYYY-MM-DD) that an instant falls on in `timeZone`. */
export function campDayOf(instant: string, timeZone: string): LocalDate {
  return toLocalDate(new Date(instant), timeZone);
}

/** The calendar day `days` after `day` (a pure calendar step, no zone involved). */
export function addCalendarDays(day: LocalDate, days: number): LocalDate {
  const [year, month, date] = day.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}
