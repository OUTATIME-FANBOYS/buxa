import type { Pool, PoolClient } from 'pg';
import type { ClassMark, MarkClassAttendanceInput } from '@buxa/contracts';
import { withOrg } from '@buxa/db';
import { isInstructorView, type Actor } from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { recordAudit } from '../shared/audit/recordAudit';
import { badRequest, forbidden, notFound } from '../shared/http/errors';

/*
 * The class register (#501): who is scheduled on one class day, and their marks. class_attendance:record is checked here, and the
 * database checks the same rule again (buxa_can_mark_attendance, migration 0011).
 */

export interface ClassRegisterRow {
  personId: string;
  name: string;
  status: ClassMark | null;
  /** True when this is today's register and the camper has no open visit at the gate. Nothing else about the visit is read. */
  notCheckedIn: boolean;
}

export interface ClassRegister {
  meetingId: string;
  sessionId: string;
  seriesId: string;
  className: string;
  sessionName: string;
  startsAt: string;
  endsAt: string;
  /** Whether this actor may mark it now. */
  editable: boolean;
  rows: ClassRegisterRow[];
}

const NO_REGISTER = 'That class day does not exist.';

async function readRegister(db: PoolClient, actor: Actor, meetingId: string): Promise<ClassRegister> {
  const { rows } = await db.query<{
    sessionId: string;
    seriesId: string;
    className: string;
    sessionName: string;
    startsAt: Date;
    endsAt: Date;
    isToday: boolean;
    isPast: boolean;
    assigned: boolean;
  }>(
    `SELECT s.id AS "sessionId", c.id AS "seriesId", c.name AS "className", s.name AS "sessionName",
            m.starts_at AS "startsAt", m.ends_at AS "endsAt",
            (m.starts_at AT TIME ZONE o.timezone)::date = (now() AT TIME ZONE o.timezone)::date AS "isToday",
            (m.starts_at AT TIME ZONE o.timezone)::date < (now() AT TIME ZONE o.timezone)::date AS "isPast",
            EXISTS (SELECT 1 FROM class_day_instructors si
                      JOIN people p ON p.org_id = si.org_id AND p.id = si.person_id
                     WHERE si.org_id = m.org_id AND si.class_day_id = m.id AND p.user_id = current_user_id()
                       AND buxa_assignment_open(m.org_id, m.class_id, p.id)) AS assigned
       FROM class_days m
       JOIN classes c ON c.org_id = m.org_id AND c.id = m.class_id
       JOIN sessions s ON s.org_id = c.org_id AND s.id = c.session_id
       JOIN orgs o ON o.id = m.org_id
      WHERE m.org_id = current_org() AND m.id = $1 AND m.status = 'active'`,
    [meetingId],
  );
  const day = rows[0];
  const instructor = isInstructorView(actor);
  // An instructor is told nothing about a class that is not theirs, not even that it exists.
  if (!day || (instructor && !day.assigned)) {
    throw notFound(NO_REGISTER);
  }
  assertAllowed(actor, 'class_attendance:record', { orgId: actor.orgId, assignedToClass: day.assigned });

  // A camper whose place has ended stays only where a mark was recorded.
  const people = await db.query<ClassRegisterRow>(
    `SELECT p.id AS "personId", p.given_name || ' ' || p.family_name AS name, a.status,
            $2::boolean AND NOT EXISTS (
              SELECT 1 FROM check_ins v WHERE v.org_id = mp.org_id AND v.person_id = mp.person_id AND v.checked_out_at IS NULL
            ) AS "notCheckedIn"
       FROM class_day_participants mp
       JOIN enrolments e ON e.org_id = mp.org_id AND e.id = mp.enrolment_id
       JOIN people p ON p.org_id = mp.org_id AND p.id = mp.person_id
       LEFT JOIN class_day_attendance a
         ON a.org_id = mp.org_id AND a.class_day_id = mp.class_day_id AND a.person_id = mp.person_id
      WHERE mp.org_id = current_org() AND mp.class_day_id = $1 AND (e.status = 'enrolled' OR a.status IS NOT NULL)
      ORDER BY p.given_name, p.family_name, p.id`,
    [meetingId, day.isToday],
  );

  return {
    meetingId,
    sessionId: day.sessionId,
    seriesId: day.seriesId,
    className: day.className,
    sessionName: day.sessionName,
    startsAt: day.startsAt.toISOString(),
    endsAt: day.endsAt.toISOString(),
    // Instructors: the class day itself. Staff and above: that day and any time after. Never ahead of the day.
    editable: !actor.archived && (day.isToday || (day.isPast && !instructor)),
    rows: people.rows,
  };
}

/** One class day's register. */
export async function classRegister(pool: Pool, actor: Actor, meetingId: string): Promise<ClassRegister> {
  assertAllowed(actor, 'class_attendance:record', { orgId: actor.orgId, assignedToClass: true });

  return withOrg(pool, actor.userId, actor.orgId, db => readRegister(db, actor, meetingId));
}

/** Saves marks, with one audit entry for each camper whose mark changed. */
export async function markClassAttendance(
  pool: Pool,
  actor: Actor,
  { meetingId, personIds, status, onlyUnmarked }: MarkClassAttendanceInput,
): Promise<void> {
  assertAllowed(actor, 'class_attendance:record', { orgId: actor.orgId, assignedToClass: true });
  await withOrg(pool, actor.userId, actor.orgId, async db => {
    // One save at a time per class day, so "from" in the audit entry is the mark that was really replaced.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 501))', [meetingId]);
    const register = await readRegister(db, actor, meetingId);
    if (!register.editable) {
      throw forbidden('This register cannot be changed now.');
    }
    const marks = new Map(register.rows.map(row => [row.personId, row.status]));
    for (const personId of new Set(personIds)) {
      const from = marks.get(personId);
      if (from === undefined) {
        throw badRequest('That camper is not on this register.');
      }
      if (from === status || (onlyUnmarked && from !== null)) {
        continue;
      }
      await db.query(
        `INSERT INTO class_day_attendance (org_id, class_day_id, person_id, status, recorded_by)
         VALUES (current_org(), $1, $2, $3, current_user_id())
         ON CONFLICT (org_id, class_day_id, person_id)
         DO UPDATE SET status = EXCLUDED.status, recorded_by = EXCLUDED.recorded_by, recorded_at = now()`,
        [meetingId, personId, status],
      );
      await recordAudit(db, {
        actor,
        action: 'attendance.class_mark',
        entity: 'class_meeting',
        entityId: meetingId,
        data: { personId, from, to: status },
      });
    }
  });
}
