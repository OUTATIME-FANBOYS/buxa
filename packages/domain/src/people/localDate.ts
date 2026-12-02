/**
 * A calendar day with no time and no zone, as `YYYY-MM-DD`. Memberships are date ranges in the camp's local time, so "today"
 * is always computed with `toLocalDate(instant, camp.timezone)`, never from the server's clock zone.
 * ISO dates sort as text, so comparing the strings compares the days.
 */
export type LocalDate = string;

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day (rejects 2027-02-30). */
export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') {
    return false;
  }
  const m = LOCAL_DATE.exec(value);
  if (!m) {
    return false;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));

  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

/** Used when nobody has said otherwise (a camp created without JavaScript). Admins can change it. */
export const DEFAULT_TIMEZONE = 'UTC';

/**
 * The standard zones a camp may use: one or more per region, the usual city for each standard time. Not every zone the runtime knows
 * (a country has many); a camp in an unlisted zone picks the nearest standard one. UTC is always here. Built once.
 */
const STANDARD_TIME_ZONES = [
  'UTC',
  // Americas
  'America/Anchorage',
  'America/Los_Angeles',
  'America/Denver',
  'America/Phoenix',
  'America/Chicago',
  'America/New_York',
  'America/Halifax',
  'America/St_Johns',
  'America/Mexico_City',
  'America/Bogota',
  'America/Lima',
  'America/Argentina/Buenos_Aires',
  'America/Sao_Paulo',
  'Pacific/Honolulu',
  // Europe
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'Europe/Stockholm',
  'Europe/Athens',
  'Europe/Helsinki',
  'Europe/Istanbul',
  'Europe/Moscow',
  // Africa
  'Africa/Lagos',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  // Asia
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  // Oceania
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Brisbane',
  'Australia/Sydney',
  'Pacific/Auckland',
] as const;

const CAMP_TIME_ZONES: ReadonlySet<string> = new Set(STANDARD_TIME_ZONES);

/** Every zone a camp may use, sorted, for a picker. */
export const campTimeZones: readonly string[] = [...CAMP_TIME_ZONES].sort((a, b) => a.localeCompare(b));

/** True for an IANA zone name a camp can use ("America/Los_Angeles"). Anything else, including free text, is false. */
export function isTimeZone(value: unknown): value is string {
  return typeof value === 'string' && CAMP_TIME_ZONES.has(value);
}

/** The calendar day it is at `instant` in `timeZone`. */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    instant,
  );
}
