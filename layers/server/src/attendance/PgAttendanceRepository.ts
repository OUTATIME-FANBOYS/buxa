import type { CampRole, LocalDate } from '@buxa/domain';
import { onSiteCountRow, visitorDayRows } from './PgVisitorCounts';
import type { DayVisitors, OnSiteCounts, VisitorWindow } from './AttendanceRepository';
import type { Pool } from 'pg';
import { withOrg, isUniqueViolation } from '@buxa/db';
import { isUuid, type Actor } from '@buxa/domain';
import { LOG_ROLE_FILTERS } from '@buxa/shared';
import { PersonNotFoundError } from '../people/PeopleRepository';
import { personExists, requirePerson } from '../people/PgPersonQueries';
import { closeVisit, closeVisitsAutomatically, insertCheckIn, replaceVisitTimes } from './PgCheckInWrites';
import { openVisit, queryCheckIns, requireCheckIn } from './PgCheckInQueries';
import { autoCheckOutNotice, notifyCampAdmins } from '../notifications/notifyCampAdmins';
import {
  AlreadyCheckedInError,
  MAX_LOG_ROWS,
  NotOnSiteError,
  type AttendanceFilterOptions,
  type AttendanceQuery,
  type AttendanceRepository,
  type AutoCheckOut,
  type CamperCamp,
  type CheckInRecord,
  type OpenCamperVisit,
  type NewCheckIn,
  type NewCheckOut,
  type NewVisitCorrection,
  type VisitCorrectionOutcome,
} from './AttendanceRepository';

/** Postgres adapter for check-ins. The partial unique index is the final guard against a second open visit, even under a race. */
export class PgAttendanceRepository implements AttendanceRepository {
  constructor(private readonly pool: Pool) {}

  openFor(userId: string, orgId: string, personId: string): Promise<CheckInRecord | null> {
    return withOrg(this.pool, userId, orgId, db => openVisit(db, personId));
  }

  onSite(userId: string, orgId: string, personIds?: readonly string[]): Promise<CheckInRecord[]> {
    if (personIds?.length === 0) {
      return Promise.resolve([]);
    }
    const scope = personIds === undefined ? [] : [personIds.filter(isUuid)];
    const where = personIds === undefined ? '' : ' AND person_id = ANY($1::uuid[])';

    return withOrg(this.pool, userId, orgId, db =>
      queryCheckIns(db, `WHERE checked_out_at IS NULL${where}`, scope, 'ORDER BY checked_in_at, id'),
    );
  }

  async checkIn(actor: Actor, input: NewCheckIn): Promise<CheckInRecord> {
    try {
      return await withOrg(this.pool, actor.userId, actor.orgId, async db => {
        if (!(await personExists(db, input.personId))) {
          throw new PersonNotFoundError();
        }
        const id = await insertCheckIn(db, actor, input);

        return requireCheckIn(db, id);
      });
    } catch (error) {
      throw isUniqueViolation(error) ? new AlreadyCheckedInError() : error;
    }
  }

  checkOut(actor: Actor, input: NewCheckOut): Promise<CheckInRecord> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const visit = await openVisit(db, input.personId);
      if (!visit) {
        throw new NotOnSiteError();
      }
      if (input.collectedByPersonId !== null) {
        await requirePerson(db, input.collectedByPersonId);
      }
      await closeVisit(db, actor, visit, input);

      return requireCheckIn(db, visit.id);
    });
  }

  correctVisit(actor: Actor, input: NewVisitCorrection): Promise<VisitCorrectionOutcome> {
    if (!isUuid(input.visitId)) {
      return Promise.resolve({ kind: 'not_found' });
    }

    return withOrg(this.pool, actor.userId, actor.orgId, async (db): Promise<VisitCorrectionOutcome> => {
      // Lock the row first, so the old times written to the audit entry are the ones this correction replaces.
      const locked = await db.query<{ id: string }>('SELECT id FROM check_ins WHERE id = $1 FOR UPDATE', [
        input.visitId,
      ]);
      if (locked.rows.length === 0) {
        return { kind: 'not_found' };
      }
      const [before] = await queryCheckIns(db, 'WHERE id = $1', [input.visitId], '');
      if (!before) {
        return { kind: 'not_found' };
      }
      if (before.checkedOutAt === null) {
        return { kind: 'still_open' };
      }
      await replaceVisitTimes(db, actor, before, before.checkedOutAt, input);
      const after = await requireCheckIn(db, input.visitId);

      return { kind: 'corrected', before, after };
    });
  }

  log(userId: string, orgId: string, query: AttendanceQuery): Promise<CheckInRecord[]> {
    const ids = [query.personId, query.sessionId, query.classId, query.checkedInBy];
    if (ids.some(id => id !== undefined && !isUuid(id))) {
      return Promise.resolve([]);
    }

    return withOrg(this.pool, userId, orgId, db =>
      queryCheckIns(
        db,
        `WHERE checked_in_at >= $1::timestamptz AND checked_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR person_id = $3::uuid)
         AND (NOT $4::boolean OR checked_out_at IS NULL)
         AND ($5::uuid IS NULL OR session_id = $5::uuid)
         AND ($6::uuid IS NULL OR class_id = $6::uuid)
         AND ($7::text IS NULL OR method = $7::text)
         AND ($8::uuid IS NULL OR checked_in_by = $8::uuid)
         AND (NOT $9::boolean OR checked_out_at IS NOT NULL)
         AND ($10::text[] IS NULL OR person_id IN (SELECT person_id FROM person_roles WHERE role = ANY($10::text[])))`,
        [
          query.from,
          query.to,
          query.personId ?? null,
          query.onSiteOnly === true,
          query.sessionId ?? null,
          query.classId ?? null,
          query.method ?? null,
          query.checkedInBy ?? null,
          query.checkedOutOnly === true,
          query.role === undefined ? null : [...LOG_ROLE_FILTERS[query.role].roles],
        ],
        'ORDER BY checked_in_at DESC, id DESC',
        MAX_LOG_ROWS,
      ),
    );
  }

  filterOptions(userId: string, orgId: string): Promise<AttendanceFilterOptions> {
    return withOrg(this.pool, userId, orgId, async db => {
      const [sessions, classes] = await Promise.all([
        db.query<{ id: string; name: string; starts_on: string | null; ends_on: string | null }>(
          'SELECT id, name, starts_on::text AS starts_on, ends_on::text AS ends_on FROM sessions ORDER BY name, id',
        ),
        db.query<{ id: string; name: string; session_id: string }>(
          'SELECT id, name, session_id FROM classes ORDER BY name, id',
        ),
      ]);

      return {
        sessions: sessions.rows.map(row => ({
          id: row.id,
          name: row.name,
          startsOn: row.starts_on,
          endsOn: row.ends_on,
        })),
        classes: classes.rows.map(row => ({ id: row.id, name: row.name, sessionId: row.session_id })),
      };
    });
  }

  /** A SECURITY DEFINER function lists the camps and one member of each, so the scheduled check-out can see them. */
  async campsWithOpenCamperVisits(): Promise<CamperCamp[]> {
    const { rows } = await this.pool.query<{ org_id: string; user_id: string | null; timezone: string }>(
      'SELECT org_id, user_id, timezone FROM buxa_camps_with_open_camper_visits()',
    );

    // A camp with no member cannot be read under row-level security, so it is skipped.
    return rows.flatMap(row =>
      row.user_id === null ? [] : [{ orgId: row.org_id, userId: row.user_id, timezone: row.timezone }],
    );
  }

  openCamperVisits(userId: string, orgId: string): Promise<OpenCamperVisit[]> {
    return withOrg(this.pool, userId, orgId, async db => {
      const { rows } = await db.query<{ id: string; person_id: string; checked_in_at: Date }>(
        `SELECT v.id, v.person_id, v.checked_in_at FROM check_ins v
          WHERE v.checked_out_at IS NULL
            AND EXISTS (SELECT 1 FROM person_roles r WHERE r.org_id = v.org_id AND r.person_id = v.person_id AND r.role = 'camper')
          ORDER BY v.checked_in_at, v.id`,
      );

      return rows.map(row => ({ id: row.id, personId: row.person_id, checkedInAt: row.checked_in_at.toISOString() }));
    });
  }

  closeAutomatically(userId: string, orgId: string, closures: readonly AutoCheckOut[]): Promise<number> {
    return withOrg(this.pool, userId, orgId, async db => {
      const closed = await closeVisitsAutomatically(db, orgId, closures);
      if (closed > 0) {
        await notifyCampAdmins(db, orgId, autoCheckOutNotice(closed));
      }

      return closed;
    });
  }
  visitorsByDay(userId: string, orgId: string, window: VisitorWindow): Promise<DayVisitors[]> {
    return withOrg(this.pool, userId, orgId, db => visitorDayRows(db, window));
  }

  onSiteCounts(
    userId: string,
    orgId: string,
    today: LocalDate,
    staffRoles: readonly CampRole[],
  ): Promise<OnSiteCounts> {
    return withOrg(this.pool, userId, orgId, db => onSiteCountRow(db, today, staffRoles));
  }
}
