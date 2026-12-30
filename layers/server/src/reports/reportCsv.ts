import { encodeCsv } from '@buxa/shared';
import type { AttendanceByDayRow, CapacityByClassRow, EnrolmentBySessionRow } from './StaffReports';
import type { ClassAttendanceRow } from './PgClassAttendance';

/** The CSV for each staff report: a header row, then one row per report row. Escaping is the shared encodeCsv rule (RFC 4180). */

export function enrolmentBySessionCsv(rows: readonly EnrolmentBySessionRow[]): string {
  return encodeCsv([
    ['Session', 'Session status', 'First day', 'Last day', 'Class days', 'Enrolled', 'Waitlisted'],
    ...rows.map(r => [r.sessionName, r.sessionStatus, r.startsOn, r.endsOn, r.classDays, r.enrolled, r.waitlisted]),
  ]);
}

export function attendanceByDayCsv(rows: readonly AttendanceByDayRow[]): string {
  return encodeCsv([['Day', 'Check-ins', 'Checked out'], ...rows.map(r => [r.day, r.checkIns, r.checkOuts])]);
}

export function capacityByClassCsv(rows: readonly CapacityByClassRow[]): string {
  return encodeCsv([
    ['Session', 'Class', 'Location', 'Starts', 'Ends', 'Capacity', 'Enrolled', 'Waitlisted', 'Places left'],
    ...rows.map(r => [
      r.sessionName,
      r.className,
      r.location,
      r.startsAt,
      r.endsAt,
      r.capacity,
      r.enrolled,
      r.waitlisted,
      r.placesLeft,
    ]),
  ]);
}

export function classAttendanceCsv(rows: readonly ClassAttendanceRow[]): string {
  return encodeCsv([
    ['Day', 'Session', 'Class', 'Starts', 'Ends', 'Scheduled', 'Present', 'Absent', 'Excused', 'Not recorded'],
    ...rows.map(r => [
      r.day,
      r.sessionName,
      r.className,
      r.startsAt,
      r.endsAt,
      r.scheduled,
      r.present,
      r.absent,
      r.excused,
      r.notRecorded,
    ]),
  ]);
}
