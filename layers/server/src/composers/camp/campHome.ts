import { authorize, can, toLocalDate } from '@buxa/domain';
import type { Actor, LocalDate } from '@buxa/domain';
import type { Class } from '@buxa/contracts';
import type { OnSiteTotals, VisitorDays } from '../../attendance/AttendanceService';
import type { CampHeadcount } from '../../people/PeopleService';
import { getRuntime } from '../../shared/runtime';
import { campContext } from './campContext';

import type { CampHome, CheckInsByDay, UpcomingSession } from '@buxa/shared/camp/campHomeTypes';
export type { CampHome, UpcomingSession };

/** How many upcoming sessions the Home page lists. */
const UPCOMING_LIMIT = 5;
/**
 * How many camp-local days the check-in chart reads, ending today. The page offers 7, 14 and 30 days, and compares each with the
 * same number of days before it, so the window is twice the longest range.
 */
export const CHART_DAYS = 60;

/** Camp facts for the Home page, read through the same services the camp's own pages use. A fact the viewer may not read is null. */
export async function loadCampHome(): Promise<CampHome> {
  const { session, actor } = await campContext();

  return campHomeFor(actor, session.user.firstName);
}

/**
 * The same facts for any actor in a camp, with the greeting name given. The home screens (getHomeData) call this, so the numbers and the
 * permission checks are the ones the camp Home page uses.
 */
export async function campHomeFor(actor: Actor, firstName: string): Promise<CampHome> {
  const { services } = getRuntime();
  const org = await services.orgs.getCamp(actor);
  const today = toLocalDate(new Date(), org.timezone);
  const canAttendance = authorize(actor, 'attendance:read').allow;
  const canEvents = authorize(actor, 'events:read').allow;

  // Totals only: the Home page shows no names here, so nothing is loaded to be counted.
  const people: Promise<CampHeadcount | null> = authorize(actor, 'people:read').allow
    ? services.people.headcount(actor)
    : Promise.resolve(null);
  const onSite: Promise<OnSiteTotals | null> = canAttendance
    ? services.attendance.onSiteCounts(actor)
    : Promise.resolve(null);
  // One read covers the whole chart window.
  const visitors: Promise<VisitorDays | null> = canAttendance
    ? services.attendance.visitorDays(actor, { from: daysBefore(today, CHART_DAYS - 1), to: today })
    : Promise.resolve(null);
  const upcoming: Promise<UpcomingSession[] | null> = canEvents ? upcomingSessions(actor) : Promise.resolve(null);

  const [headcount, onSiteTotals, visitorDays, sessions] = await Promise.all([people, onSite, visitors, upcoming]);
  // The minor flag is contact-level: only roles that may read contact details get the split. Everyone else gets the totals alone.
  const checkInsByDay = visitorDays ? checkInsPerDay(visitorDays, today, can(actor, 'people:read_contact')) : null;
  // Null, not a false zero, for a viewer who cannot see status.
  const membershipStatus = headcount?.membership ?? null;

  return {
    campId: org.id,
    name: org.name,
    firstName,
    canRename: can(actor, 'org:update'),
    people: headcount ? headcount.people : null,
    onSite: onSiteTotals ? onSiteTotals.total : null,
    checkedInToday: checkInsByDay ? checkInsByDay.days[checkInsByDay.days.length - 1].count : null,
    validMemberships: membershipStatus ? membershipStatus.valid : null,
    upcomingSessions: sessions,
    checkInsByDay,
    onSiteByAge:
      onSiteTotals && onSiteTotals.minors !== null
        ? { adults: onSiteTotals.total - onSiteTotals.minors, minors: onSiteTotals.minors }
        : null,
    membershipStatus,
  };
}

/** The day `n` days before a camp-local day (a pure calendar step, no zone involved). */
export function daysBefore(day: LocalDate, n: number): LocalDate {
  const [y, m, d] = day.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/** One entry for each of the CHART_DAYS days ending `today`, oldest first: the days with nobody are filled with zero. */
export function checkInsPerDay(visitors: VisitorDays, today: LocalDate, showMinors: boolean): CheckInsByDay {
  const byDate = new Map(visitors.days.map(day => [day.date, day] as const));
  const days = Array.from({ length: CHART_DAYS }, (_, i) => {
    const date = daysBefore(today, CHART_DAYS - 1 - i);

    return byDate.get(date) ?? { date, count: 0, minors: showMinors ? 0 : null };
  });

  return { days, complete: visitors.complete };
}

/** The next classes of every session, soonest first. Needs events:read (checked by the caller). */
async function upcomingSessions(actor: Actor): Promise<UpcomingSession[]> {
  const { classes } = getRuntime().services;
  const listed = await classes.listSessions(actor);
  if (!listed.ok) {
    return [];
  }
  const now = Date.now();
  const perSession = await Promise.all(
    listed.value.map(async session => {
      const found = await classes.listClasses(actor, session.id);

      return found.ok ? found.value : [];
    }),
  );

  return perSession
    .flat()
    .filter((c: Class) => Date.parse(c.startsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, UPCOMING_LIMIT)
    .map(c => ({ id: c.id, className: c.name, startsAt: c.startsAt, location: c.location }));
}
