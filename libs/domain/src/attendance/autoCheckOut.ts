import { toLocalDate } from '../people/localDate';

/**
 * The scheduled check-out. At 23:00 camp time every open visit of a camper is closed (staff visits stay open for now). The rule
 * is pure: it takes the visit's check-in, the instant of the run and the camp's IANA zone, and says when the visit is due.
 */

/** The camp-local hour at which open camper visits are closed. */
export const AUTO_CHECK_OUT_HOUR = 23;

/** The note an automatic check-out writes on the visit. */
export const AUTO_CHECK_OUT_NOTE = 'Closed automatically at 23:00';

const LOCAL_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The zone's offset from UTC at `instant`, in milliseconds (local wall time minus UTC). */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const field = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find(p => p.type === type)?.value);
  const wallAsUtc = Date.UTC(
    field('year'),
    field('month') - 1,
    field('day'),
    field('hour'),
    field('minute'),
    field('second'),
  );
  const wholeSeconds = Math.floor(instant.getTime() / 1000) * 1000;

  return wallAsUtc - wholeSeconds;
}

/** The instant of `hour`:00 on the camp-local calendar day `day` (YYYY-MM-DD) in `timeZone`. */
function localHourToInstant(day: string, hour: number, timeZone: string): Date {
  const m = LOCAL_DAY.exec(day);
  if (!m) {
    throw new Error(`not a calendar day: ${day}`);
  }
  const wallAsUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour);
  // The offset can differ between the guess and the true instant across a clock change; one correction settles it.
  const firstGuess = wallAsUtc - zoneOffsetMs(new Date(wallAsUtc), timeZone);

  return new Date(wallAsUtc - zoneOffsetMs(new Date(firstGuess), timeZone));
}

/** 23:00 on the camp-local day the visit started, as an instant. */
export function autoCheckOutBoundary(checkedInAt: Date, timeZone: string): Date {
  return localHourToInstant(toLocalDate(checkedInAt, timeZone), AUTO_CHECK_OUT_HOUR, timeZone);
}

/**
 * When an open visit is closed automatically, or null while it is not yet due. It is due once 23:00 of the camp-local day it
 * started has passed. The check-out is that 23:00, but never before the check-in: a visit that started after 23:00 closes at its
 * own check-in time, so a check-out is never earlier than the check-in.
 */
export function autoCheckOutAt(checkedInAt: Date, now: Date, timeZone: string): Date | null {
  const boundary = autoCheckOutBoundary(checkedInAt, timeZone);
  if (now.getTime() < boundary.getTime()) {
    return null;
  }

  return checkedInAt.getTime() > boundary.getTime() ? new Date(checkedInAt.getTime()) : boundary;
}
