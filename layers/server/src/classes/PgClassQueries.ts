import { isUuid, MAX_AGE_LIMIT, type ActiveEnrolmentFacts } from '@buxa/domain';
import type { Class, Enrolment, EnrolmentStatus, Session, SessionDeleteImpact, SessionStatus } from '@buxa/contracts';
import { toIso, type Db } from '../people/pgRows';
import { ClassNotFoundError, EnrolmentNotFoundError, SessionNotFoundError } from './errors';

/*
 * Reads for sessions, classes and enrolments, and the row-to-record mapping. Every query runs inside withOrg, so row-level
 * security decides what is visible; the org is never in the SQL. Instants are formatted as ISO strings by the mappers.
 *
 * The `sessions` table holds the sessions, `classes` holds what a camper enrols in, and `class_days` holds each date and time
 * of a class. The TypeScript names lag behind: a `Class` here is a class day, and a `Series` is a class (docs/BRD.md section 10).
 * An enrolment names both its class and a class day.
 */

/** A session (parent) row. Dates are text YYYY-MM-DD, or NULL when no class has been given a time yet. */
export interface SessionRow {
  id: string;
  name: string;
  description: string | null;
  starts_on: string | null;
  ends_on: string | null;
  class_count: number;
  is_public: boolean;
  status: SessionStatus;
  archived_at: Date | null;
  created_at: Date;
  price_minor: number | null;
  price_currency: string | null;
  /** The session's own age range (aliased from the session row, so it does not clash with a class's range). */
  session_age_min: number | null;
  session_age_max: number | null;
  discount_type: 'percentage' | 'amount' | null;
  discount_value: number | null;
  discount_until: string | null;
}

/** A class row: its own time range, ages and camp size, with its session's name and the seat counts from the same statement. */
export interface ClassRow {
  id: string;
  session_id: string;
  session_name: string;
  name: string;
  age_min: number | null;
  age_max: number | null;
  capacity: number;
  starts_at: Date;
  ends_at: Date;
  location: string;
  seats_taken: number;
  waitlisted: number;
  /** Each instructor's person id and display name, as json from the same statement. */
  instructors: { id: string; name: string }[];
  dates_outside_session: boolean;
  class_id: string;
  occurrence_status: 'active' | 'cancelled';
  cancel_reason: string | null;
}

export interface EnrolmentRow {
  id: string;
  class_day_id: string;
  class_name: string;
  camper_id: string;
  camper_name: string;
  status: EnrolmentStatus;
  created_at: Date;
  override_reason: string | null;
}

/** A class with no age bound is stored as NULL. The contract always carries numbers, so the open ends are filled in on read. */
export const toAgeRange = (min: number | null, max: number | null): { minAge: number; maxAge: number } => ({
  minAge: min ?? 0,
  maxAge: max ?? MAX_AGE_LIMIT,
});

export function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    classCount: row.class_count,
    isPublic: row.is_public,
    status: row.status,
    archivedAt: row.archived_at ? toIso(row.archived_at) : null,
    createdAt: toIso(row.created_at),
    priceMinor: row.price_minor,
    priceCurrency: row.price_currency,
    ageMin: row.session_age_min,
    ageMax: row.session_age_max,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    discountUntil: row.discount_until,
  };
}

export function toClass(row: ClassRow): Class {
  return {
    id: row.id,
    sessionId: row.session_id,
    sessionName: row.session_name,
    name: row.name,
    ageRange: toAgeRange(row.age_min, row.age_max),
    capacity: row.capacity,
    startsAt: toIso(row.starts_at),
    endsAt: toIso(row.ends_at),
    location: row.location,
    instructorIds: row.instructors.map(i => i.id),
    instructors: row.instructors.map(i => ({ id: i.id, name: i.name })),
    seatsTaken: row.seats_taken,
    waitlisted: row.waitlisted,
    datesOutsideSession: row.dates_outside_session,
    seriesId: row.class_id,
    occurrenceStatus: row.occurrence_status,
    cancelReason: row.cancel_reason,
  };
}

export function toEnrolment(row: EnrolmentRow): Enrolment {
  return {
    id: row.id,
    classId: row.class_day_id,
    className: row.class_name,
    camperId: row.camper_id,
    camperName: row.camper_name,
    status: row.status,
    enrolledAt: toIso(row.created_at),
    overrideReason: row.override_reason,
  };
}

/** The camper's enrolled or waitlisted classes, as the overlap rule sees them. Cancelled ones free their time. */
export function toActiveFacts(row: {
  class_day_id: string;
  class_name: string;
  starts_at: Date;
  ends_at: Date;
}): ActiveEnrolmentFacts {
  return {
    sessionId: row.class_day_id,
    className: row.class_name,
    startsAt: toIso(row.starts_at),
    endsAt: toIso(row.ends_at),
  };
}

const SESSION_COLUMNS = `p.id, p.name, p.description, to_char(p.starts_on, 'YYYY-MM-DD') AS starts_on,
  to_char(p.ends_on, 'YYYY-MM-DD') AS ends_on, p.is_public, p.status, p.archived_at, p.created_at,
  p.price_minor, p.price_currency, p.age_min AS session_age_min, p.age_max AS session_age_max,
  p.discount_type, p.discount_value, to_char(p.discount_until, 'YYYY-MM-DD') AS discount_until,
  (SELECT count(*)::int FROM classes cs WHERE cs.session_id = p.id) AS class_count`;

/** Seats and instructors are counted in the same statement, so a class read is one consistent snapshot. */
const classColumns = (
  seatsTaken: string,
  waitlisted: string,
) => `s.id, s.session_id AS session_id, p.name AS session_name, s.name, s.age_min, s.age_max, s.capacity,
  s.starts_at, s.ends_at, s.location,
  s.dates_outside_session, s.class_id, s.status AS occurrence_status, s.cancel_reason,
  ${seatsTaken} AS seats_taken,
  ${waitlisted} AS waitlisted,
  COALESCE((SELECT json_agg(json_build_object('id', i.id::text, 'name', trim(i.given_name || ' ' || i.family_name))
                             ORDER BY i.given_name, i.family_name, i.id)
              FROM class_day_instructors si JOIN people i ON i.id = si.person_id
             WHERE si.class_day_id = s.id), '[]'::json) AS instructors`;

const waitlistedIn = (seriesId: string) =>
  `(SELECT count(*)::int FROM enrolments e WHERE e.class_id = ${seriesId} AND e.status = 'waitlisted')`;

export const CLASS_COLUMNS = classColumns('session_seats_taken(s.id)', waitlistedIn('s.class_id'));

const ENROLMENT_COLUMNS = `e.id, e.class_day_id AS class_day_id, s.name AS class_name, e.person_id AS camper_id,
  trim(p.given_name || ' ' || p.family_name) AS camper_name, e.status, e.created_at, e.override_reason`;

const ENROLMENT_FROM = `FROM enrolments e
  JOIN class_days s ON s.id = e.class_day_id
  JOIN people p ON p.id = e.person_id`;

export const CLASS_FROM = 'FROM class_days s JOIN sessions p ON p.id = s.session_id';

export async function listSessionRows(db: Db): Promise<Session[]> {
  const { rows } = await db.query<SessionRow>(
    `SELECT ${SESSION_COLUMNS} FROM sessions p ORDER BY p.starts_on NULLS LAST, p.created_at, p.id`,
  );

  return rows.map(toSession);
}

export async function getSession(db: Db, id: string): Promise<Session | null> {
  if (!isUuid(id)) {
    return null;
  }
  const { rows } = await db.query<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM sessions p WHERE p.id = $1`, [id]);

  return rows[0] ? toSession(rows[0]) : null;
}

export async function requireSession(db: Db, id: string): Promise<Session> {
  const found = await getSession(db, id);
  if (!found) {
    throw new SessionNotFoundError();
  }

  return found;
}

export async function getClass(db: Db, id: string): Promise<Class | null> {
  if (!isUuid(id)) {
    return null;
  }
  const { rows } = await db.query<ClassRow>(`SELECT ${CLASS_COLUMNS} ${CLASS_FROM} WHERE s.id = $1`, [id]);

  return rows[0] ? toClass(rows[0]) : null;
}

export async function requireClass(db: Db, id: string): Promise<Class> {
  const found = await getClass(db, id);
  if (!found) {
    throw new ClassNotFoundError();
  }

  return found;
}

export async function listClassRows(db: Db, sessionId: string): Promise<Class[]> {
  // Places belong to the series, not the day, so each series is counted once however many days it has.
  const { rows } = await db.query<ClassRow>(
    `WITH series AS MATERIALIZED (
       SELECT c.class_id, series_seats_taken(c.class_id) AS seats_taken, ${waitlistedIn('c.class_id')} AS waitlisted
         FROM (SELECT DISTINCT class_id FROM class_days WHERE session_id = $1) c
     )
     SELECT ${classColumns('x.seats_taken', 'x.waitlisted')}
       ${CLASS_FROM} JOIN series x ON x.class_id = s.class_id
      WHERE s.session_id = $1 ORDER BY s.starts_at, s.id`,
    [sessionId],
  );

  return rows.map(toClass);
}

export async function requireSessionExists(db: Db, id: string): Promise<void> {
  if (!isUuid(id)) {
    throw new SessionNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>('SELECT id FROM sessions WHERE id = $1', [id]);
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
}

export async function requireClassExists(db: Db, id: string): Promise<void> {
  if (!isUuid(id)) {
    throw new ClassNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>('SELECT id FROM class_days WHERE id = $1', [id]);
  if (rows.length === 0) {
    throw new ClassNotFoundError();
  }
}

export async function listEnrolmentRows(db: Db, classId: string): Promise<Enrolment[]> {
  const { rows } = await db.query<EnrolmentRow>(
    `SELECT ${ENROLMENT_COLUMNS} ${ENROLMENT_FROM}
      WHERE e.class_id = (SELECT x.class_id FROM class_days x WHERE x.id = $1)
      ORDER BY e.created_at, e.id`,
    [classId],
  );

  return rows.map(toEnrolment);
}

export async function requireEnrolment(db: Db, id: string): Promise<Enrolment> {
  const { rows } = await db.query<EnrolmentRow>(`SELECT ${ENROLMENT_COLUMNS} ${ENROLMENT_FROM} WHERE e.id = $1`, [id]);
  if (!rows[0]) {
    throw new EnrolmentNotFoundError();
  }

  return toEnrolment(rows[0]);
}

/** The camper's enrolled and waitlisted classes in the camp, read after the camper's row is locked. */
export async function activeFactsFor(db: Db, camperId: string): Promise<ActiveEnrolmentFacts[]> {
  const { rows } = await db.query<{ class_day_id: string; class_name: string; starts_at: Date; ends_at: Date }>(
    `SELECT e.class_day_id AS class_day_id, s.name AS class_name, s.starts_at, s.ends_at
       FROM enrolments e
       JOIN class_days s ON s.id = e.class_day_id
      WHERE e.person_id = $1 AND e.status IN ('enrolled', 'waitlisted')
      ORDER BY s.starts_at, e.class_day_id`,
    [camperId],
  );

  return rows.map(toActiveFacts);
}

/**
 * What deleting a draft session removes, counted in one statement: its classes, groups, rooms, assignments, instructor links and
 * registration-form links. The screen lists these before the person types the session's name.
 */
export async function getSessionDeleteImpact(db: Db, sessionId: string): Promise<SessionDeleteImpact> {
  if (!isUuid(sessionId)) {
    throw new SessionNotFoundError();
  }
  const { rows } = await db.query<SessionDeleteImpact>(
    `SELECT (SELECT count(*)::int FROM class_days s WHERE s.session_id = p.id) AS classes,
            (SELECT count(*)::int FROM groups g WHERE g.session_id = p.id) AS groups,
            (SELECT count(*)::int FROM rooms r WHERE r.session_id = p.id) AS rooms,
            (SELECT count(*)::int FROM assignments a WHERE a.session_id = p.id) AS assignments,
            (SELECT count(*)::int FROM class_day_instructors si JOIN class_days s ON s.id = si.class_day_id
              WHERE s.session_id = p.id) AS instructors,
            (SELECT count(*)::int FROM registration_forms rf
              WHERE rf.org_id = p.org_id
                AND (p.id = ANY(rf.draft_session_ids)
                     OR EXISTS (SELECT 1 FROM registration_form_sessions f WHERE f.form_id = rf.id AND f.session_id = p.id))) AS "formLinks"
       FROM sessions p WHERE p.id = $1`,
    [sessionId],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }

  return rows[0];
}

/** A class's session status, or null when the class is not in the camp. The enrolment and hold writes use it to refuse a closed session. */
/** The session status and the dates flag of a class (null when the class is not in the camp). Read with the hold and enrolment checks. */
export async function classAcceptanceOf(
  db: Db,
  classId: string,
): Promise<{ status: SessionStatus; datesOutsideSession: boolean } | null> {
  const { rows } = await db.query<{ status: SessionStatus; dates_outside_session: boolean }>(
    `SELECT p.status, s.dates_outside_session FROM class_days s JOIN sessions p ON p.id = s.session_id AND p.org_id = s.org_id WHERE s.id = $1`,
    [classId],
  );
  const row = rows[0];
  if (!row) {
    return null;
  }

  return { status: row.status, datesOutsideSession: row.dates_outside_session };
}
