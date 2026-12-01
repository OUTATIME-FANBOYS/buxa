import type { Actor } from '@buxa/domain';
import { recordAudit } from '../audit/recordAudit';
import type { Db } from '../people/pgRows';
import {
  NotOnSiteError,
  type CheckInRecord,
  type NewCheckIn,
  type NewCheckOut,
  type NewVisitCorrection,
} from './AttendanceRepository';

/**
 * Replaces the times of a closed visit and writes `attendance.correct` with the old and new times and the reason. The caller has
 * locked the row and checked that it is closed; the new check-out is never null, so the row cannot reopen.
 */
export async function replaceVisitTimes(
  db: Db,
  actor: Actor,
  before: CheckInRecord,
  previousCheckedOutAt: string,
  input: NewVisitCorrection,
): Promise<void> {
  await db.query(
    `UPDATE check_ins SET checked_in_at = $2::timestamptz, checked_out_at = $3::timestamptz WHERE id = $1`,
    [before.id, input.checkedInAt, input.checkedOutAt],
  );
  await recordAudit(db, {
    actor,
    action: 'attendance.correct',
    entity: 'check_in',
    entityId: before.id,
    data: {
      personId: before.personId,
      previousCheckedInAt: before.checkedInAt,
      previousCheckedOutAt,
      checkedInAt: input.checkedInAt,
      checkedOutAt: input.checkedOutAt,
      reason: input.reason,
    },
  });
}

/** Inserts a visit and its audit entries (one for the check-in, and one for an override). Returns the new id. */
export async function insertCheckIn(db: Db, actor: Actor, input: NewCheckIn): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, override_reason, note,
                            session_id, session_unassigned)
     VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      actor.orgId,
      input.personId,
      input.at,
      actor.userId,
      input.method,
      input.overrideReason,
      input.note,
      input.sessionId,
      input.sessionUnassigned,
    ],
  );
  const id = rows[0].id;
  await recordAudit(db, {
    actor,
    action: 'attendance.check_in',
    entity: 'check_in',
    entityId: id,
    data: {
      personId: input.personId,
      method: input.method,
      sessionId: input.sessionId,
      sessionUnassigned: input.sessionUnassigned,
    },
  });
  if (input.overrideReason !== null) {
    await recordAudit(db, {
      actor,
      action: 'attendance.override',
      entity: 'check_in',
      entityId: id,
      data: { personId: input.personId, phase: 'check_in', reason: input.overrideReason },
    });
  }

  return id;
}

/**
 * Closes an open visit. Check-out fields are set; an override reason or note given now is added, not dropped.
 * The update only matches a visit that is still open, so a concurrent check-out cannot overwrite the first collector.
 * Throws NotOnSiteError when no row was closed (another check-out won, or the visit was already closed).
 */
export async function closeVisit(db: Db, actor: Actor, visit: CheckInRecord, input: NewCheckOut): Promise<void> {
  const closed = await db.query(
    `UPDATE check_ins
        SET checked_out_at = $2::timestamptz, checked_out_by = $3, collected_by_person_id = $4,
            override_reason = COALESCE($5::text, override_reason), note = COALESCE($6::text, note)
      WHERE id = $1 AND checked_out_at IS NULL`,
    [visit.id, input.at, actor.userId, input.collectedByPersonId, input.overrideReason, input.note],
  );
  if (closed.rowCount !== 1) {
    throw new NotOnSiteError();
  }
  await recordAudit(db, {
    actor,
    action: 'attendance.check_out',
    entity: 'check_in',
    entityId: visit.id,
    data: { personId: input.personId, collectedByPersonId: input.collectedByPersonId },
  });
  if (input.overrideReason !== null) {
    await recordAudit(db, {
      actor,
      action: 'attendance.override',
      entity: 'check_in',
      entityId: visit.id,
      data: { personId: input.personId, phase: 'check_out', reason: input.overrideReason },
    });
  }
}
