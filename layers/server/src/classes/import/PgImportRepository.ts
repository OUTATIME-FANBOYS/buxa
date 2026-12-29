import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import { isUuid, type Actor, type ExistingSession, type PlannedWrite } from '@buxa/domain';
import { recordAudit } from '../../shared/audit/recordAudit';
import { systemClock, type Clock } from '../../shared/clock';
import { toIso, type Db } from '../../people/pgRows';
import { getSession } from '../PgClassQueries';
import { ClassNotFoundError, isClashRefusal, SessionNotFoundError } from '../errors';
import { translateClassWriteError } from '../pgClassErrors';
import { conflict } from '../../shared/http/errors';
import type { ImportRepository, ImportUpload } from './ImportRepository';

interface PgImportOptions {
  now?: Clock;
}

interface CampSessionRow {
  id: string;
  session_id: string;
  class_name: string;
  starts_at: Date;
  ends_at: Date;
  location: string;
  capacity: number;
  seats_taken: number;
  external_key: string | null;
  instructor_ids: string[];
}

/**
 * Postgres adapter for the bulk import. `applyImport` runs the whole plan in one withOrg transaction: every create and update,
 * its session audit entry, and the import.upload entry. A refusal or a driver error throws from inside the transaction, so
 * nothing from the file is saved. Row-level security limits every statement to the actor's camp.
 *
 * A created session copies its class's instructor ratio, as a session made by hand does. Instructor names and ratios on the
 * planned write are not stored, as in the in-memory adapter.
 */
export class PgImportRepository implements ImportRepository {
  private readonly now: Clock;

  constructor(
    private readonly pool: Pool,
    options: PgImportOptions = {},
  ) {
    this.now = options.now ?? systemClock;
  }

  listCampSessions(userId: string, orgId: string): Promise<ExistingSession[]> {
    return withOrg(this.pool, userId, orgId, async db => {
      const { rows } = await db.query<CampSessionRow>(
        `SELECT s.id, s.session_id, c.name AS class_name, s.starts_at, s.ends_at, s.location, s.capacity, s.external_key,
                (SELECT count(*)::int FROM enrolments e WHERE e.class_meeting_id = s.id AND e.status = 'enrolled') AS seats_taken,
                ARRAY(SELECT si.person_id FROM session_instructors si
                       WHERE si.class_meeting_id = s.id AND s.status = 'active') AS instructor_ids
           FROM class_meetings s JOIN sessions c ON c.id = s.session_id
          ORDER BY s.starts_at, s.id`,
      );

      return rows.map(r => ({
        id: r.id,
        classId: r.session_id,
        className: r.class_name,
        startsAt: toIso(r.starts_at),
        endsAt: toIso(r.ends_at),
        location: r.location,
        capacity: r.capacity,
        seatsTaken: r.seats_taken,
        externalKey: r.external_key,
        instructorIds: r.instructor_ids,
      }));
    });
  }

  applyImport(actor: Actor, upload: ImportUpload, writes: readonly PlannedWrite[]): Promise<void> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      for (const w of writes) {
        if (w.kind === 'create') {
          await createSession(db, actor, upload, w);
        } else {
          await updateSession(db, actor, upload, w);
        }
      }

      await recordAudit(db, {
        actor,
        action: 'import.upload',
        entity: 'import',
        entityId: randomUUID(),
        data: {
          fileName: upload.fileName,
          rows: upload.rows,
          created: upload.created,
          updated: upload.updated,
          refused: upload.refused,
          at: this.now().toISOString(),
        },
      });
    }).catch((error: unknown) => {
      // A clash found by the database (the preview's data went stale) is told to the person, not reported as a failure.
      const translated = translateClassWriteError(error);
      throw isClashRefusal(translated) ? conflict(translated.message) : translated;
    });
  }
}

async function createSession(db: Db, actor: Actor, upload: ImportUpload, w: PlannedWrite): Promise<void> {
  if (!(await getSession(db, w.classId))) {
    throw new ClassNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO class_meetings (org_id, session_id, name, age_min, age_max, starts_at, ends_at, location, capacity, external_key)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9, $10)
     RETURNING id`,
    [
      actor.orgId,
      w.classId,
      w.name,
      w.ageRange.minAge,
      w.ageRange.maxAge,
      w.startsAt,
      w.endsAt,
      w.location,
      w.capacity,
      w.externalKey,
    ],
  );
  await recordAudit(db, {
    actor,
    action: 'session.create',
    entity: 'session',
    entityId: rows[0].id,
    data: {
      classId: w.classId,
      startsAt: w.startsAt,
      endsAt: w.endsAt,
      externalKey: w.externalKey,
      importFile: upload.fileName,
    },
  });
}

async function updateSession(db: Db, actor: Actor, upload: ImportUpload, w: PlannedWrite): Promise<void> {
  if (!(await getSession(db, w.classId))) {
    throw new ClassNotFoundError();
  }
  if (w.sessionId === null || !isUuid(w.sessionId)) {
    throw new SessionNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>(
    `UPDATE class_meetings
        SET session_id = $2, name = $3, age_min = $4, age_max = $5, starts_at = $6::timestamptz, ends_at = $7::timestamptz,
            location = $8, capacity = $9, external_key = $10
      WHERE id = $1
      RETURNING id`,
    [
      w.sessionId,
      w.classId,
      w.name,
      w.ageRange.minAge,
      w.ageRange.maxAge,
      w.startsAt,
      w.endsAt,
      w.location,
      w.capacity,
      w.externalKey,
    ],
  );
  if (rows.length === 0) {
    throw new SessionNotFoundError();
  }
  await recordAudit(db, {
    actor,
    action: 'session.update',
    entity: 'session',
    entityId: rows[0].id,
    data: { startsAt: w.startsAt, endsAt: w.endsAt, importFile: upload.fileName },
  });
}
