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
 * The standard zones a camp may use: one per standard offset and region, so there are no near-duplicates. The label is the standard
 * offset and a name ("(GMT+01:00) Paris"); daylight saving moves the clock in summer and the zone name still applies. UTC is always
 * here. Built once.
 */
export const CAMP_TIME_ZONE_OPTIONS: readonly { readonly zone: string; readonly label: string }[] = [
  { zone: 'Pacific/Honolulu', label: '(GMT-10:00) Hawaii' },
  { zone: 'America/Anchorage', label: '(GMT-09:00) Alaska' },
  { zone: 'America/Los_Angeles', label: '(GMT-08:00) Pacific Time (US & Canada)' },
  { zone: 'America/Denver', label: '(GMT-07:00) Mountain Time (US & Canada)' },
  { zone: 'America/Chicago', label: '(GMT-06:00) Central Time (US & Canada)' },
  { zone: 'America/New_York', label: '(GMT-05:00) Eastern Time (US & Canada)' },
  { zone: 'America/Halifax', label: '(GMT-04:00) Atlantic Time (Canada)' },
  { zone: 'America/St_Johns', label: '(GMT-03:30) Newfoundland' },
  { zone: 'America/Sao_Paulo', label: '(GMT-03:00) Brasilia' },
  { zone: 'UTC', label: '(GMT+00:00) UTC' },
  { zone: 'Europe/London', label: '(GMT+00:00) London' },
  { zone: 'Europe/Paris', label: '(GMT+01:00) Paris' },
  { zone: 'Africa/Cairo', label: '(GMT+02:00) Cairo' },
  { zone: 'Europe/Athens', label: '(GMT+02:00) Athens' },
  { zone: 'Europe/Istanbul', label: '(GMT+03:00) Istanbul' },
  { zone: 'Asia/Dubai', label: '(GMT+04:00) Dubai' },
  { zone: 'Asia/Karachi', label: '(GMT+05:00) Karachi' },
  { zone: 'Asia/Kolkata', label: '(GMT+05:30) India' },
  { zone: 'Asia/Dhaka', label: '(GMT+06:00) Dhaka' },
  { zone: 'Asia/Bangkok', label: '(GMT+07:00) Bangkok' },
  { zone: 'Asia/Singapore', label: '(GMT+08:00) Singapore' },
  { zone: 'Asia/Tokyo', label: '(GMT+09:00) Tokyo' },
  { zone: 'Australia/Adelaide', label: '(GMT+09:30) Adelaide' },
  { zone: 'Australia/Sydney', label: '(GMT+10:00) Sydney' },
  { zone: 'Pacific/Auckland', label: '(GMT+12:00) Auckland' },
];

const CAMP_TIME_ZONES: ReadonlySet<string> = new Set(CAMP_TIME_ZONE_OPTIONS.map(option => option.zone));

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
