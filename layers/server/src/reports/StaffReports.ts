import type { AttendanceFilter, Class, Session, SessionStatus } from '@buxa/contracts';
import { toLocalDate, type Actor } from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { badRequest } from '../shared/http/errors';
import { MAX_LOG_ROWS } from '../attendance/AttendanceRepository';
import type { AttendanceService } from '../attendance/AttendanceService';
import type { ClassService } from '../classes/ClassService';
import type { Outcome } from '../classes/outcome';
import { attendanceByDayCsv, capacityByClassCsv, enrolmentBySessionCsv } from './reportCsv';

/**
 * The three staff reports (MVP): enrolment by session, attendance by day and capacity by class. Each returns its rows (typed) and
 * the same rows as CSV text. Reports are read-only and built from the existing services, never from the database.
 *
 * Permissions follow the screens they summarise:
 * - enrolment by session and capacity by class sum the camp's classes, so they need classes:manage (staff and above). A viewer or
 *   an instructor is refused, since their class lists are partial and a camp-wide total would not be the camp's.
 * - attendance by day reads the attendance log, so it needs attendance:read. An instructor is refused there too (not_assigned).
 *
 * Only active class days count. A cancelled day takes no place (see Class.occurrenceStatus), so it is left out of every total.
 */

export interface EnrolmentBySessionRow {
  sessionName: string;
  sessionStatus: SessionStatus;
  startsOn: string | null;
  endsOn: string | null;
  /** Active class days in the session. */
  classDays: number;
  enrolled: number;
  waitlisted: number;
}

export interface AttendanceByDayRow {
  /** The camp-local day the visits checked in. */
  day: string;
  checkIns: number;
  /** Of those visits, the ones already checked out. */
  checkOuts: number;
}

export interface CapacityByClassRow {
  sessionName: string;
  className: string;
  location: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  enrolled: number;
  waitlisted: number;
  /** Capacity minus enrolled, never below zero. */
  placesLeft: number;
}

/** A report's rows and the same rows as CSV (RFC 4180, spreadsheet-safe, with a header row). */
export interface ReportResult<Row> {
  rows: Row[];
  csv: string;
}

export interface StaffReportsDeps {
  classes: Pick<ClassService, 'listSessions' | 'listClasses'>;
  attendance: Pick<AttendanceService, 'log'>;
  /** The camp's IANA zone, for the camp-local day of each visit. */
  timeZoneOf: (actor: Actor) => Promise<string>;
}

export interface StaffReports {
  enrolmentBySession(actor: Actor): Promise<ReportResult<EnrolmentBySessionRow>>;
  attendanceByDay(actor: Actor, filter: AttendanceFilter): Promise<ReportResult<AttendanceByDayRow>>;
  capacityByClass(actor: Actor): Promise<ReportResult<CapacityByClassRow>>;
}

function expectOk<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) {
    throw new Error(outcome.failure.message);
  }

  return outcome.value;
}

export function createStaffReports({ classes, attendance, timeZoneOf }: StaffReportsDeps): StaffReports {
  /** Every session of the camp with its active class days, in the order the sessions list gives. */
  async function activeClassesBySession(actor: Actor): Promise<{ session: Session; days: Class[] }[]> {
    assertAllowed(actor, 'classes:manage');
    const sessions = expectOk(await classes.listSessions(actor));

    return Promise.all(
      sessions.map(async session => ({
        session,
        days: expectOk(await classes.listClasses(actor, session.id)).filter(day => day.occurrenceStatus === 'active'),
      })),
    );
  }

  return {
    async enrolmentBySession(actor) {
      const bySession = await activeClassesBySession(actor);
      const rows: EnrolmentBySessionRow[] = bySession.map(({ session, days }) => ({
        sessionName: session.name,
        sessionStatus: session.status,
        startsOn: session.startsOn,
        endsOn: session.endsOn,
        classDays: days.length,
        enrolled: days.reduce((sum, day) => sum + day.seatsTaken, 0),
        waitlisted: days.reduce((sum, day) => sum + day.waitlisted, 0),
      }));

      return { rows, csv: enrolmentBySessionCsv(rows) };
    },

    async attendanceByDay(actor, filter) {
      // The attendance log refuses an instructor (not_assigned) and a viewer (role_not_allowed) here.
      assertAllowed(actor, 'attendance:read');
      const entries = await attendance.log(actor, filter);
      if (entries.length >= MAX_LOG_ROWS) {
        throw badRequest('That is too many visits to report at once. Choose a shorter date range.');
      }
      const zone = await timeZoneOf(actor);
      const days = new Map<string, { checkIns: number; checkOuts: number }>();
      for (const entry of entries) {
        const day = toLocalDate(new Date(entry.checkedInAt), zone);
        const counts = days.get(day) ?? { checkIns: 0, checkOuts: 0 };
        counts.checkIns += 1;
        if (entry.checkedOutAt !== null) {
          counts.checkOuts += 1;
        }
        days.set(day, counts);
      }
      const rows: AttendanceByDayRow[] = [...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, counts]) => ({ day, ...counts }));

      return { rows, csv: attendanceByDayCsv(rows) };
    },

    async capacityByClass(actor) {
      const bySession = await activeClassesBySession(actor);
      const rows: CapacityByClassRow[] = bySession.flatMap(({ session, days }) =>
        days.map(day => ({
          sessionName: session.name,
          className: day.name,
          location: day.location,
          startsAt: day.startsAt,
          endsAt: day.endsAt,
          capacity: day.capacity,
          enrolled: day.seatsTaken,
          waitlisted: day.waitlisted,
          placesLeft: Math.max(day.capacity - day.seatsTaken, 0),
        })),
      );

      return { rows, csv: capacityByClassCsv(rows) };
    },
  };
}
