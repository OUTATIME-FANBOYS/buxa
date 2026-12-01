import type { ClockFormat } from '@buxa/domain';

/**
 * Every formatter takes its zone explicitly and has no default. Which zone is passed is the caller's decision:
 * - the camp's zone (`orgs.timezone`) decides which camp day a visit belongs to, and is used for day filters;
 * - the viewer's zone (their browser's, from `VIEWER_TIME_ZONE_COOKIE`) is the zone a person reads a time in.
 */

/** The cookie the browser sets once with its own IANA zone name. It holds nothing else about the person. */
export const VIEWER_TIME_ZONE_COOKIE = 'buxa_tz';

const MAX_ZONE_LENGTH = 64;

/** True when `zone` is an IANA zone Intl knows. An unknown name makes Intl throw a RangeError. */
export function isValidTimeZone(zone: string): boolean {
  if (zone.length === 0 || zone.length > MAX_ZONE_LENGTH) {
    return false;
  }
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: zone }).format(0);

    return true;
  } catch {
    return false;
  }
}

/** The zone a person's times are shown in: the cookie's zone when it is a valid IANA zone, otherwise the camp's zone. */
export function resolveViewerZone(cookieValue: string | undefined, campZone: string): string {
  return cookieValue !== undefined && isValidTimeZone(cookieValue) ? cookieValue : campZone;
}

/** "09:05" from an instant, in the camp's zone, on a 24-hour clock. */
function clock24(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instant),
  );
}

/** "09:05" becomes "9:05 AM", "00:05" becomes "12:05 AM", "12:00" becomes "12:00 PM". */
function clock12(hhmm: string): string {
  const [hours, minutes] = hhmm.split(':');
  const hour = Number(hours);

  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The camp's wall-clock time, for example "09:05" (24-hour) or "9:05 AM" (12-hour). */
export function formatCampTime(instant: string, timeZone: string, clockFormat: ClockFormat): string {
  const hhmm = clock24(instant, timeZone);

  return clockFormat === '12h' ? clock12(hhmm) : hhmm;
}

/** Day and time, for example "13 Nov, 09:12" (24-hour) or "13 Nov, 9:12 AM" (12-hour). */
export function formatCampDateTime(instant: string, timeZone: string, clockFormat: ClockFormat): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(new Date(instant));

  return `${day}, ${formatCampTime(instant, timeZone, clockFormat)}`;
}
