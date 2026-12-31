import type { Pool } from 'pg';
import type { AttendanceFilter } from '@buxa/contracts';
import { withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { classAttendanceCsv } from './reportCsv';
import type { ReportResult } from './StaffReports';

/** One class day: who was scheduled in it and what was recorded. */
export interface ClassAttendanceRow {
  /** The camp-local day the class met. */
  day: string;
  sessionName: string;
  className: string;
  startsAt: string;
  endsAt: string;
  scheduled: number;
  present: number;
  absent: number;
  excused: number;
  notRecorded: number;
}

/**
 * The class attendance report: the active class days in the date range that have someone scheduled, from class_day_participants and
 * class_day_attendance. A camper whose place is no longer enrolled counts only where their attendance was recorded. Needs
 * attendance:read, like attendance by day, so a viewer or an instructor is refused. Row-level security applies too.
 */
export async function classAttendanceReport(
  pool: Pool,
  actor: Actor,
  filter: Pick<AttendanceFilter, 'from' | 'to'>,
): Promise<ReportResult<ClassAttendanceRow>> {
  assertAllowed(actor, 'attendance:read');
  const found = await withOrg(pool, actor.userId, actor.orgId, async db => {
    const { rows } = await db.query<Omit<ClassAttendanceRow, 'startsAt' | 'endsAt'> & { startsAt: Date; endsAt: Date }>(
      `SELECT to_char(m.starts_at AT TIME ZONE o.timezone, 'YYYY-MM-DD') AS day,
              s.name AS "sessionName", c.name AS "className", m.starts_at AS "startsAt", m.ends_at AS "endsAt",
              count(*)::int AS scheduled,
              count(*) FILTER (WHERE a.status = 'present')::int AS present,
              count(*) FILTER (WHERE a.status = 'absent')::int AS absent,
              count(*) FILTER (WHERE a.status = 'excused')::int AS excused,
              count(*) FILTER (WHERE a.status IS NULL)::int AS "notRecorded"
         FROM class_day_participants mp
         JOIN enrolments e ON e.org_id = mp.org_id AND e.id = mp.enrolment_id
         JOIN class_days m ON m.org_id = mp.org_id AND m.id = mp.class_day_id AND m.status = 'active'
         JOIN classes c ON c.org_id = m.org_id AND c.id = m.class_id
         JOIN sessions s ON s.org_id = c.org_id AND s.id = c.session_id
         JOIN orgs o ON o.id = mp.org_id
         LEFT JOIN class_day_attendance a
           ON a.org_id = mp.org_id AND a.class_day_id = mp.class_day_id AND a.person_id = mp.person_id
        WHERE mp.org_id = current_org()
          AND (m.starts_at AT TIME ZONE o.timezone)::date BETWEEN $1::date AND $2::date
          AND (e.status = 'enrolled' OR a.status IS NOT NULL)
        GROUP BY m.id, o.timezone, s.name, c.name
        ORDER BY m.starts_at, c.name`,
      [filter.from, filter.to],
    );

    return rows.map(r => ({ ...r, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() }));
  });

  return { rows: found, csv: classAttendanceCsv(found) };
}
