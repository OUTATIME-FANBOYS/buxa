import { serializeCalendar, type ClockFormat } from '@buxa/domain';
import { formatCampTime } from '@buxa/shared';
import type { ChildDetail, ChildMembership, ChildSession, GuardedChild } from '@buxa/server/guardian/guardianPortal';

/*
 * Pure rules for the guardian pages: dates in the camp's zone, ages, the next class, the week grouping, the emergency-contact state and
 * the calendar feed. No database and no session, so each rule is tested on its own. Dates are "YYYY-MM-DD" in the camp's zone.
 */

/** The camp-local calendar day of an instant, for example "2027-07-05". */
export function campDay(instant: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    typeof instant === 'string' ? new Date(instant) : instant,
  );
}

/** Today's day in the camp's zone. A guardian in another zone must see the camp's today, not their own. */
export function campToday(timeZone: string, now: Date = new Date()): string {
  return campDay(now, timeZone);
}

/** Whole years old on a given day. A birthday counts on the day itself. */
export function ageOn(dateOfBirth: string, today: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const hadBirthday = tm > bm || (tm === bm && td >= bd);

  return ty - by - (hadBirthday ? 0 : 1);
}

/** Two letters for an avatar, from the first letter of each name. */
export function initials(givenName: string, familyName: string): string {
  const first = givenName.trim().charAt(0);
  const last = familyName.trim().charAt(0);

  return `${first}${last}`.toUpperCase();
}

/** The sessions that have not started yet, in the order the query gave (soonest first). */
export function upcomingSessions(sessions: readonly ChildSession[], nowMs: number): ChildSession[] {
  return sessions.filter(s => Date.parse(s.startsAt) >= nowMs);
}

/** The session that starts next, or null when nothing is still to come. */
export function nextUp(sessions: readonly ChildSession[], nowMs: number): ChildSession | null {
  return upcomingSessions(sessions, nowMs)[0] ?? null;
}

/** The Monday of the week that holds a camp-local day, as "YYYY-MM-DD". Weeks start on Monday. */
export function weekStartOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const dayOfWeek = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(y, m - 1, d - dayOfWeek));

  return monday.toISOString().slice(0, 10);
}

export interface WeekGroup<T> {
  weekStart: string;
  items: T[];
}

/**
 * Items grouped by the camp-local week of their start, read by `startOf`. Order is kept, so the groups come out soonest first. Generic
 * so a row can keep whatever it carries, such as the child it belongs to.
 */
export function groupByWeek<T>(items: readonly T[], timeZone: string, startOf: (item: T) => string): WeekGroup<T>[] {
  const groups: WeekGroup<T>[] = [];
  for (const item of items) {
    const weekStart = weekStartOf(campDay(startOf(item), timeZone));
    const last = groups[groups.length - 1];
    if (last && last.weekStart === weekStart) {
      last.items.push(item);
    } else {
      groups.push({ weekStart, items: [item] });
    }
  }

  return groups;
}

/** "13:00–15:00" in the camp's zone and the person's clock. The en dash is the range mark. */
export function timeRange(startsAt: string, endsAt: string, timeZone: string, clockFormat: ClockFormat): string {
  return `${formatCampTime(startsAt, timeZone, clockFormat)}–${formatCampTime(endsAt, timeZone, clockFormat)}`;
}

/** "Week of 4 Jan". The date is a Monday, so no zone can move it to another day. */
export function weekLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split('-').map(Number);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );

  return `Week of ${day}`;
}

/** A calendar day written in full, for example "15 Jun 2013". Used for dates that have no time, such as a birthday. */
export function calendarDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);

  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** "Mon 4 Jan", in the camp's zone. */
export function dayLabel(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(instant),
  );
}

/** Emergency contact is either on file or missing. The page shows "Action needed" for a missing one. */
export type EmergencyContactState = { kind: 'on-file'; name: string; detail: string } | { kind: 'missing' };

export function emergencyContactState(child: ChildDetail): EmergencyContactState {
  const name = child.emergencyContactName?.trim();
  if (!name) {
    return { kind: 'missing' };
  }
  const detail = [child.emergencyContactRelationship, child.emergencyContactPhone]
    .map(part => part?.trim())
    .filter(Boolean)
    .join(' · ');

  return { kind: 'on-file', name, detail };
}

/**
 * The season pass: the membership that is not revoked and still runs on the given day. Null when none does. A revoked membership never
 * counts, however recent.
 */
export function activeSeasonPass(memberships: readonly ChildMembership[], today: string): ChildMembership | null {
  return memberships.find(m => m.revokedAt === null && m.startsOn <= today && m.endsOn >= today) ?? null;
}

/** One child's sessions, tagged with the child, for the calendar feed. */
export interface FeedSession {
  child: GuardedChild;
  session: ChildSession;
}

/**
 * The calendar file for the given sessions. Each event carries its exact instant in UTC, so it starts at the same moment in every
 * calendar app. A calendar app shows that moment in the phone's zone, not the camp's; the page says so next to the link.
 */
export function scheduleCalendar(items: readonly FeedSession[], campName: string, generatedAt: Date): string {
  return serializeCalendar({
    campName,
    generatedAt,
    classes: items.map(({ child, session }) => ({
      id: `${child.id}-${session.startsAt}-${session.className}`,
      className: `${session.className} (${child.givenName})`,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      location: session.location,
    })),
  });
}
