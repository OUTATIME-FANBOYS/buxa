import { isUuid, type Actor, type DiscountType } from '@buxa/domain';
import { decideCancel, decideRestore, type OccurrenceCommand, type OccurrenceStatus } from '@buxa/domain';
import type { NewSessionInput, SessionDeleteImpact, SessionEditInput, SessionStatus } from '@buxa/contracts';
import { recordAudit } from '../shared/audit/recordAudit';
import { type Db } from '../people/pgRows';
import type { ClassRecord } from './ClassRepository';
import {
  ClassNotFoundError,
  InstructorNotFoundError,
  SessionDatesBlockedError,
  SessionNotDraftError,
  SessionNotFoundError,
  SessionPublishBlockedError,
  OccurrenceRefusedError,
} from './errors';
import { applyDatesPlan, flaggedClassNames, planDatesChange } from './PgSessionDates';
import { lockLocationAndCheck } from './PgLocationRule';
import { sameSessionDetails, sessionEditAudit, type SessionDetails } from './sessionEditAudit';

/*
 * Writes for sessions (the parent rows) and classes (the time-range rows). Each write audits itself in the same transaction.
 * Table names follow migration 0022: a session is a row of `classes`, a class is a row of `sessions`.
 */

/** Inserts a session (a date range that holds classes) and audits it. Returns its id. */
export async function insertSession(db: Db, actor: Actor, input: NewSessionInput): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO sessions (org_id, name, description, starts_on, ends_on, is_public, status, price_minor, price_currency,
                          age_min, age_max, discount_type, discount_value, discount_until)
     VALUES ($1, $2, $3, $4::date, $5::date, $6, 'draft', $7, $8, $9, $10, $11, $12, $13::date) RETURNING id`,
    [
      actor.orgId,
      input.name,
      input.description,
      input.startsOn,
      input.endsOn,
      input.isPublic ?? false,
      input.priceMinor ?? null,
      input.priceCurrency ?? null,
      input.ageMin ?? null,
      input.ageMax ?? null,
      input.discountType ?? null,
      input.discountValue ?? null,
      input.discountUntil ?? null,
    ],
  );
  const id = rows[0].id;
  await recordAudit(db, {
    actor,
    action: 'session.create',
    entity: 'session',
    entityId: id,
    data: { name: input.name, status: 'draft' },
  });

  return id;
}

/**
 * Saves a session's details. Locks the row first, so the audit entry records the values that were really replaced.
 * Nothing is written when no value changed. Throws SessionNotFoundError when the session is not in the camp.
 */
export async function updateSessionRow(
  db: Db,
  actor: Actor,
  sessionId: string,
  input: SessionEditInput,
): Promise<void> {
  const { rows } = await db.query<{
    name: string;
    description: string | null;
    starts_on: string | null;
    ends_on: string | null;
    is_public: boolean;
    price_minor: number | null;
    price_currency: string | null;
    age_min: number | null;
    age_max: number | null;
    discount_type: DiscountType | null;
    discount_value: number | null;
    discount_until: string | null;
  }>(
    `SELECT name, description, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on, is_public,
            price_minor, price_currency, age_min, age_max, discount_type, discount_value,
            to_char(discount_until, 'YYYY-MM-DD') AS discount_until
       FROM sessions WHERE id = $1 AND org_id = $2 FOR UPDATE`,
    [sessionId, actor.orgId],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  const before: SessionDetails = {
    name: rows[0].name,
    description: rows[0].description ?? '',
    startsOn: rows[0].starts_on,
    endsOn: rows[0].ends_on,
    isPublic: rows[0].is_public,
    priceMinor: rows[0].price_minor,
    priceCurrency: rows[0].price_currency,
    ageMin: rows[0].age_min,
    ageMax: rows[0].age_max,
    discountType: rows[0].discount_type,
    discountValue: rows[0].discount_value,
    discountUntil: rows[0].discount_until,
  };
  const after: SessionDetails = {
    name: input.name,
    description: input.description,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    isPublic: input.isPublic ?? false,
    priceMinor: input.priceMinor ?? null,
    priceCurrency: input.priceCurrency ?? null,
    ageMin: input.ageMin ?? null,
    ageMax: input.ageMax ?? null,
    discountType: input.discountType ?? null,
    discountValue: input.discountValue ?? null,
    discountUntil: input.discountUntil ?? null,
  };
  if (sameSessionDetails(before, after)) {
    return;
  }
  // A change of dates re-plans the flags. The plan is made before anything is written: a shrink that would flag a class with people on
  // it throws, so the rollback leaves the session and every class as they were. A rename alone does not touch the flags.
  const datesChanged = before.startsOn !== after.startsOn || before.endsOn !== after.endsOn;
  const days = { startsOn: input.startsOn, endsOn: input.endsOn };
  const plan = datesChanged ? await planDatesChange(db, actor.orgId, sessionId, days) : null;
  if (plan && plan.blocked.length > 0) {
    throw new SessionDatesBlockedError(plan.blocked.map(c => c.name));
  }
  await db.query(
    `UPDATE sessions
        SET name = $3, description = $4, starts_on = $5::date, ends_on = $6::date, is_public = $7,
            price_minor = $8, price_currency = $9, age_min = $10, age_max = $11,
            discount_type = $12, discount_value = $13, discount_until = $14::date
      WHERE id = $1 AND org_id = $2`,
    [
      sessionId,
      actor.orgId,
      after.name,
      after.description,
      after.startsOn,
      after.endsOn,
      after.isPublic,
      after.priceMinor,
      after.priceCurrency,
      after.ageMin,
      after.ageMax,
      after.discountType,
      after.discountValue,
      after.discountUntil,
    ],
  );
  if (plan) {
    await applyDatesPlan(db, actor, sessionId, after.name, days, plan);
  }
  await recordAudit(db, {
    actor,
    action: 'session.update',
    entity: 'session',
    entityId: sessionId,
    data: sessionEditAudit(before, after),
  });
}

/**
 * Deletes a session through buxa_delete_session_v2 (migration 0035). The database refuses a session that holds classes; the app
 * checks classes:manage with authorize() before it calls this. Audits `session.delete`.
 */
export async function deleteSessionRow(db: Db, actor: Actor, sessionId: string, name: string): Promise<void> {
  await db.query('SELECT buxa_delete_session_v2($1, $2)', [actor.orgId, sessionId]);
  await recordAudit(db, { actor, action: 'session.delete', entity: 'session', entityId: sessionId, data: { name } });
}

/**
 * Deletes a session's classes (rows of `sessions`) and then the session, through buxa_delete_session_with_classes_v1 (migration 0052).
 * The function refuses a session whose classes hold enrolments, holds, registrations, check-ins or season passes, and deletes nothing
 * then. Audits `class.delete` for each class and `session.delete` for the session, in the same transaction.
 */
export async function deleteSessionWithClassesRow(
  db: Db,
  actor: Actor,
  sessionId: string,
  name: string,
): Promise<void> {
  const { rows } = await db.query<{ deleted_class_id: string; deleted_class_name: string }>(
    'SELECT deleted_class_id, deleted_class_name FROM buxa_delete_session_with_classes_v1($1, $2)',
    [actor.orgId, sessionId],
  );
  for (const row of rows) {
    await recordAudit(db, {
      actor,
      action: 'class.delete',
      entity: 'class',
      entityId: row.deleted_class_id,
      data: { name: row.deleted_class_name, session: name },
    });
  }
  await recordAudit(db, {
    actor,
    action: 'session.delete',
    entity: 'session',
    entityId: sessionId,
    data: { name, classes: rows.length },
  });
}

/**
 * Archives a session (status archived, archived_at stamped) or unarchives it (back to live, archived_at cleared), and audits it.
 * Unarchiving a session that is not archived changes nothing. Throws SessionNotFoundError when the session is not in the camp.
 */
export async function setSessionArchivedRow(db: Db, actor: Actor, sessionId: string, archived: boolean): Promise<void> {
  const { rows } = await db.query<{ status: SessionStatus }>(
    'SELECT status FROM sessions WHERE id = $1 AND org_id = $2 FOR UPDATE',
    [sessionId, actor.orgId],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  if (archived) {
    await db.query(
      `UPDATE sessions SET status = 'archived', archived_at = COALESCE(archived_at, now()) WHERE id = $1 AND org_id = $2`,
      [sessionId, actor.orgId],
    );
  } else if (rows[0].status === 'archived') {
    await db.query(`UPDATE sessions SET status = 'live', archived_at = NULL WHERE id = $1 AND org_id = $2`, [
      sessionId,
      actor.orgId,
    ]);
  } else {
    return;
  }
  await recordAudit(db, {
    actor,
    action: archived ? 'session.archive' : 'session.unarchive',
    entity: 'session',
    entityId: sessionId,
    data: { from: rows[0].status },
  });
}

/**
 * Takes a draft session live: registration and enrolment are accepted from now on. Audits `session.publish`. A session that is
 * already live changes nothing. An archived session is refused (SessionNotDraftError): it is unarchived instead.
 */
export async function publishSessionRow(db: Db, actor: Actor, sessionId: string): Promise<void> {
  const { rows } = await db.query<{ status: SessionStatus }>(
    'SELECT status FROM sessions WHERE id = $1 AND org_id = $2 FOR UPDATE',
    [sessionId, actor.orgId],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  if (rows[0].status === 'live') {
    return;
  }
  if (rows[0].status === 'archived') {
    throw new SessionNotDraftError('archived');
  }
  // A session with a flagged class cannot go live until its dates are fixed (migration 0059).
  const flagged = await flaggedClassNames(db, actor.orgId, sessionId);
  if (flagged.length > 0) {
    throw new SessionPublishBlockedError(flagged);
  }
  await db.query(`UPDATE sessions SET status = 'live' WHERE id = $1 AND org_id = $2`, [sessionId, actor.orgId]);
  await recordAudit(db, { actor, action: 'session.publish', entity: 'session', entityId: sessionId, data: {} });
}

/**
 * Deletes a draft session with everything under it through buxa_delete_draft_session_v1 (migration 0053): its classes, and through
 * the cascade its groups, rooms, assignments, instructor links and form links. The database refuses a session that is not a draft.
 * Audits `class.delete` for each class and `session.delete` with the counts, in the same transaction. The audit holds names and
 * counts of the session's own setup, no personal data.
 */
export async function deleteDraftSessionRow(
  db: Db,
  actor: Actor,
  sessionId: string,
  name: string,
  impact: SessionDeleteImpact,
): Promise<void> {
  const { rows } = await db.query<{ deleted_class_id: string; deleted_class_name: string }>(
    'SELECT deleted_class_id, deleted_class_name FROM buxa_delete_draft_session_v1($1, $2)',
    [actor.orgId, sessionId],
  );
  for (const row of rows) {
    await recordAudit(db, {
      actor,
      action: 'class.delete',
      entity: 'class',
      entityId: row.deleted_class_id,
      data: { name: row.deleted_class_name, session: name },
    });
  }
  await recordAudit(db, {
    actor,
    action: 'session.delete',
    entity: 'session',
    entityId: sessionId,
    data: { name, status: 'draft', ...impact },
  });
}

/** Sets whether a session has a public page, and audits it. Throws SessionNotFoundError when the session is not in the camp. */
export async function setSessionPublicRow(db: Db, actor: Actor, sessionId: string, isPublic: boolean): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    'UPDATE sessions SET is_public = $3 WHERE id = $1 AND org_id = $2 RETURNING id',
    [sessionId, actor.orgId, isPublic],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  await recordAudit(db, {
    actor,
    action: 'session.update',
    entity: 'session',
    entityId: sessionId,
    data: { isPublic },
  });
}

/**
 * Every instructor must be a person in this camp. Row-level security makes another camp's people invisible, so a foreign id
 * is simply missing from the result.
 */
export async function requireInstructors(db: Db, instructorIds: readonly string[]): Promise<string[]> {
  const unique = [...new Set(instructorIds)];
  if (unique.length === 0) {
    return unique;
  }
  if (!unique.every(isUuid)) {
    throw new InstructorNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>('SELECT id FROM people WHERE id = ANY($1::uuid[])', [unique]);
  if (rows.length !== unique.length) {
    throw new InstructorNotFoundError();
  }

  return unique;
}

/**
 * Cancels one day of a series, or restores it. The row is locked first, so the decision is made on the state it is
 * written over. The series and its other days are not changed. Audits "occurrence.cancel" or "occurrence.restore" in
 * the same transaction.
 */
export async function setOccurrenceStatusRow(
  db: Db,
  actor: Actor,
  occurrenceId: string,
  command: OccurrenceCommand,
): Promise<void> {
  const { rows } = await db.query<{
    session_id: string;
    class_id: string;
    status: OccurrenceStatus;
    name: string;
    location: string;
    starts_at: Date;
    ends_at: Date;
  }>(
    'SELECT session_id, class_id, status, name, location, starts_at, ends_at FROM class_meetings WHERE id = $1 AND org_id = $2 FOR UPDATE',
    [occurrenceId, actor.orgId],
  );
  if (rows.length === 0) {
    throw new ClassNotFoundError();
  }
  const current = rows[0];
  if (command.kind === 'cancel') {
    if (decideCancel(current).kind === 'refuse') {
      throw new OccurrenceRefusedError('already_cancelled');
    }
    await db.query(
      "UPDATE class_meetings SET status = 'cancelled', cancelled_at = now(), cancel_reason = $3 WHERE id = $1 AND org_id = $2",
      [occurrenceId, actor.orgId, command.reason],
    );
    await recordAudit(db, {
      actor,
      action: 'occurrence.cancel',
      entity: 'occurrence',
      entityId: occurrenceId,
      data: { classId: current.session_id, seriesId: current.class_id, reason: command.reason },
    });

    return;
  }
  if (decideRestore(current).kind === 'refuse') {
    throw new OccurrenceRefusedError('not_cancelled');
  }
  // A restored day takes its place again, so it must not overlap a class in its location.
  await lockLocationAndCheck(
    db,
    actor.orgId,
    { name: current.name, location: current.location },
    [{ startsAt: current.starts_at.toISOString(), endsAt: current.ends_at.toISOString() }],
    current.class_id,
  );
  await db.query(
    "UPDATE class_meetings SET status = 'active', cancelled_at = NULL, cancel_reason = NULL WHERE id = $1 AND org_id = $2",
    [occurrenceId, actor.orgId],
  );
  await recordAudit(db, {
    actor,
    action: 'occurrence.restore',
    entity: 'occurrence',
    entityId: occurrenceId,
    data: { classId: current.session_id, seriesId: current.class_id },
  });
}

/**
 * Inserts a class under a session and links its instructors. The name and ages are given here; the session's date range is
 * widened by the database trigger (migration 0022) so it covers the class. The session must exist in the camp.
 */
export async function insertClass(
  db: Db,
  actor: Actor,
  sessionId: string,
  input: ClassRecord,
  seriesId: string | null = null,
): Promise<string> {
  // A day written with no series (seriesId null) gets its own one-day series from the trigger (migration 0060); a series write passes it.
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO class_meetings (org_id, session_id, name, age_min, age_max, starts_at, ends_at, location, capacity, class_id)
     SELECT $1, p.id, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9, $10::uuid
       FROM sessions p WHERE p.id = $2
     RETURNING id`,
    [
      actor.orgId,
      sessionId,
      input.name,
      input.ageRange.minAge,
      input.ageRange.maxAge,
      input.startsAt,
      input.endsAt,
      input.location,
      input.capacity,
      seriesId,
    ],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  const id = rows[0].id;
  const instructors = await requireInstructors(db, input.instructorIds);
  if (instructors.length > 0) {
    await db.query(
      'INSERT INTO session_instructors (org_id, class_meeting_id, person_id) SELECT $1, $2, unnest($3::uuid[])',
      [actor.orgId, id, instructors],
    );
  }
  // The audit keeps the instructors' ids (the people's names are not copied into the log), so a later read can show who was linked.
  await recordAudit(db, {
    actor,
    action: 'class.create',
    entity: 'class',
    entityId: id,
    data: { sessionId, startsAt: input.startsAt, endsAt: input.endsAt, instructorIds: instructors },
  });

  return id;
}

/**
 * Updates a class's own fields and replaces its instructors. The camp-size floor is a trigger (migration 0008) and the function
 * that replaces instructors is in migration 0022. Throws ClassNotFoundError when the class is not in the camp.
 */
export async function updateClassRow(db: Db, actor: Actor, classId: string, input: ClassRecord): Promise<void> {
  // The row is locked first, and a class outside the camp is refused before anything is written.
  const { rows: current } = await db.query<{ id: string }>(
    'SELECT id FROM class_meetings WHERE id = $1 AND org_id = $2 FOR UPDATE',
    [classId, actor.orgId],
  );
  if (current.length === 0) {
    throw new ClassNotFoundError();
  }
  // The service refuses a class outside its session's dates before this runs, so a saved class is inside them and its flag is cleared
  // here, in the same statement (migration 0059).
  await db.query(
    `UPDATE class_meetings
        SET name = $3, age_min = $4, age_max = $5, starts_at = $6::timestamptz, ends_at = $7::timestamptz,
            location = $8, capacity = $9, dates_outside_session = false
      WHERE id = $1 AND org_id = $2`,
    [
      classId,
      actor.orgId,
      input.name,
      input.ageRange.minAge,
      input.ageRange.maxAge,
      input.startsAt,
      input.endsAt,
      input.location,
      input.capacity,
    ],
  );
  const instructors = await requireInstructors(db, input.instructorIds);
  await db.query('SELECT buxa_replace_class_instructors_v2($1, $2, $3::uuid[])', [actor.orgId, classId, instructors]);
  await recordAudit(db, {
    actor,
    action: 'class.update',
    entity: 'class',
    entityId: classId,
    data: { startsAt: input.startsAt, endsAt: input.endsAt, capacity: input.capacity, instructorIds: instructors },
  });
}

/** Deletes a class through buxa_delete_class (migration 0022), which refuses a class with enrolments. Audits `class.delete`. */
export async function deleteClassRow(db: Db, actor: Actor, classId: string, name: string): Promise<void> {
  await db.query('SELECT buxa_delete_class_v2($1, $2)', [actor.orgId, classId]);
  await recordAudit(db, { actor, action: 'class.delete', entity: 'class', entityId: classId, data: { name } });
}
