import { DAY_MS } from '../dates';
import { isStaffRole, toLocalDate, type CampRole, type LocalDate } from '@buxa/domain';

/** A visit as the summary reads it: who, when in, and when out (null while still on site). */
export interface SummaryVisit {
  personId: string;
  checkedInAt: string;
  checkedOutAt: string | null;
}

/** A person as the summary reads it: only the roles, to tell campers from staff. */
export interface SummaryPerson {
  id: string;
  roles: readonly CampRole[];
}

export interface DailySummaryRow {
  /** The camp day (camp time zone). */
  day: LocalDate;
  /** People on site at the end of the day: checked in by then and not yet checked out. */
  onSiteAtEnd: number;
  /** Campers checked in that day (each person once). */
  campers: number;
  /** Staff checked in that day (each person once). */
  staff: number;
  /** Visits that checked in that day. */
  arrivals: number;
  /** Visits that checked out that day. */
  closed: number;
  /** Mean time on site, in whole minutes, for the visits that closed that day. Null when none closed. */
  averageMinutes: number | null;
}

/** Arrivals in one hour of the camp day, one count per day (aligned with `DailySummary.days`). */
export interface ArrivalHourRow {
  hour: number;
  counts: number[];
}

export interface DailySummary {
  days: DailySummaryRow[];
  /** Only the hours that had an arrival in the range, in order. */
  arrivalsByHour: ArrivalHourRow[];
}

type PersonKind = 'staff' | 'camper' | null;

interface PlacedVisit {
  personId: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  inDay: LocalDate;
  outDay: LocalDate | null;
  hour: number;
}

const MINUTE_MS = 60_000;

/** Every camp day from `from` to `to`, inclusive, as YYYY-MM-DD. A pure calendar walk: no zone is involved. */
export function campDays(from: LocalDate, to: LocalDate): LocalDate[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const days: LocalDate[] = [];
  for (let t = start; t <= end; t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }

  return days;
}

/** The hour of day (0 to 23) of an instant, in the given zone. */
export function hourIn(instant: Date, timeZone: string): number {
  const hour = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(instant);

  return Number(hour) % 24;
}

/**
 * The daily summary for a range of camp days. Days group by the camp's zone, as the log does, and the arrivals-by-hour table is in
 * camp time too, so an arrival sits under the day it counts on. The visits are the rows the log loaded for the range: a visit that
 * checked in before the range is not among them, so the on-site count is only complete from the range's first day onward.
 */
export function dailySummary(
  visits: readonly SummaryVisit[],
  people: readonly SummaryPerson[],
  days: readonly LocalDate[],
  timeZone: string,
): DailySummary {
  const kindOf = new Map(people.map(person => [person.id, personKind(person.roles)] as const));
  const placed = visits.map(visit => placeVisit(visit, timeZone));
  const inRange = placed.filter(visit => days.includes(visit.inDay));
  const rows = days.map(day => dayRow(placed, kindOf, day));
  const hours = [...new Set(inRange.map(visit => visit.hour))].sort((a, b) => a - b);
  const arrivalsByHour = hours.map(hour => ({
    hour,
    counts: days.map(day => inRange.filter(visit => visit.inDay === day && visit.hour === hour).length),
  }));

  return { days: rows, arrivalsByHour };
}

function placeVisit(visit: SummaryVisit, timeZone: string): PlacedVisit {
  return {
    ...visit,
    inDay: toLocalDate(new Date(visit.checkedInAt), timeZone),
    outDay: visit.checkedOutAt === null ? null : toLocalDate(new Date(visit.checkedOutAt), timeZone),
    hour: hourIn(new Date(visit.checkedInAt), timeZone),
  };
}

function dayRow(
  placed: readonly PlacedVisit[],
  kindOf: ReadonlyMap<string, PersonKind>,
  day: LocalDate,
): DailySummaryRow {
  const arrived = placed.filter(visit => visit.inDay === day);
  const closing = placed.filter(visit => visit.outDay === day && visit.checkedOutAt !== null);
  const onSite = placed.filter(visit => visit.inDay <= day && (visit.outDay === null || visit.outDay > day));
  const minutes = closing.map(visit => minutesBetween(visit.checkedInAt, visit.checkedOutAt ?? visit.checkedInAt));
  const arrivedPeople = new Set(arrived.map(visit => visit.personId));

  return {
    day,
    onSiteAtEnd: new Set(onSite.map(visit => visit.personId)).size,
    campers: countKind(arrivedPeople, kindOf, 'camper'),
    staff: countKind(arrivedPeople, kindOf, 'staff'),
    arrivals: arrived.length,
    closed: closing.length,
    averageMinutes: minutes.length === 0 ? null : Math.round(sum(minutes) / minutes.length),
  };
}

/** Staff when any role is a staff role; otherwise a camper when the camper role is held; otherwise neither (a guardian). */
function personKind(roles: readonly CampRole[]): PersonKind {
  if (roles.some(role => isStaffRole(role))) {
    return 'staff';
  }

  return roles.includes('camper') ? 'camper' : null;
}

function countKind(
  people: ReadonlySet<string>,
  kindOf: ReadonlyMap<string, PersonKind>,
  kind: 'staff' | 'camper',
): number {
  return [...people].filter(id => kindOf.get(id) === kind).length;
}

function minutesBetween(checkedInAt: string, checkedOutAt: string): number {
  return (Date.parse(checkedOutAt) - Date.parse(checkedInAt)) / MINUTE_MS;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
