import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, poolConfigFor } from '../src';

// The history is squashed into one baseline (libs/db/migrations/0001_baseline.sql). The per-migration upgrade tests that
// used to live here applied a numbered file to a database that already held data, and those files no longer exist. Old
// databases are rebuilt, not upgraded, so there is no upgrade path left to test. What these tests keep is the end state:
// each test builds a fresh database with migrate() and checks a rule or a shape that the old migrations had added.
//
// Tests removed with the squash, because they tested a migration that no longer exists:
//   * 0018 to 0020 (name split, external_key backfill, clock_format drop): the shape is checked in the first describe.
//   * 0022 (class template moved into its session), 0050 (session price copied to each class), 0051 (teacher links and
//     class_teachers drop), 0053 (existing sessions made live), 0060 and 0061 "stops on ambiguous data", 0066 "stops on
//     same-location overlaps": each checked a data backfill or a refusal for rows that existed before the migration ran.

const url = process.env.DATABASE_URL;

function requireDatabaseUrl(): string {
  if (!url) {
    throw new Error('DATABASE_URL is not set for the baseline tests.');
  }

  return url;
}

interface Handle {
  root: pg.Pool;
  pool: pg.Pool;
  dbName: string;
}

/** Creates an empty database and applies every migration file to it: the baseline is the whole schema. */
async function createMigratedDatabase(dbName: string): Promise<Handle & { applied: string[] }> {
  const root = new pg.Pool(poolConfigFor(requireDatabaseUrl()));
  root.on('error', () => {});
  await root.query(`CREATE DATABASE "${dbName}"`);
  const parsed = new URL(requireDatabaseUrl());
  parsed.pathname = `/${dbName}`;
  const pool = new pg.Pool(poolConfigFor(parsed.toString()));
  pool.on('error', () => {});
  const applied = await migrate(pool);

  return { root, pool, dbName, applied };
}

async function dropDatabase(handle: Handle | null): Promise<void> {
  if (!handle) {
    return;
  }
  await handle.pool.end().catch(() => {});
  await handle.root.query(`DROP DATABASE IF EXISTS "${handle.dbName}" WITH (FORCE)`).catch(() => {});
  await handle.root.end().catch(() => {});
}

/** A camp with one class, its registration form and one version of it. Returns the ids the tests need. */
async function seedClassAndForm(pool: pg.Pool, tag: string, className: string) {
  const org = await pool.query<{ id: string }>(
    `INSERT INTO orgs (name, slug) VALUES ('Baseline camp', $1) RETURNING id`,
    [`baseline-${tag}`],
  );
  const orgId = org.rows[0].id;
  const cls = await pool.query<{ id: string }>(
    `INSERT INTO sessions (org_id, name, starts_on, ends_on) VALUES ($1, $2, '2027-04-05', '2027-04-23') RETURNING id`,
    [orgId, className],
  );
  const form = await pool.query<{ id: string }>(
    `INSERT INTO registration_forms (org_id, name, draft_name) VALUES ($1, 'Form', 'Form') RETURNING id`,
    [orgId],
  );
  await pool.query(
    `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES ($1, $2, 1, '[]'::jsonb)`,
    [orgId, form.rows[0].id],
  );

  return { orgId, classId: cls.rows[0].id, formId: form.rows[0].id };
}

/** One series of the Art Camp: 15 weekday mornings in three weeks, every occurrence written with the series key. */
async function seedArtCampSeries(pool: pg.Pool, orgId: string, classId: string): Promise<string> {
  const series = await pool.query<{ id: string }>(
    `INSERT INTO classes (org_id, session_id, name, age_min, age_max, capacity, location, weekdays, series_starts_at, series_ends_at)
     VALUES ($1, $2, 'Art Camp', 5, 15, 20, 'Studio 5', ARRAY[1, 2, 3, 4, 5]::smallint[], '2027-04-05T09:00:00Z', '2027-04-23T12:00:00Z')
     RETURNING id`,
    [orgId, classId],
  );
  const seriesId = series.rows[0].id;
  await pool.query(
    `INSERT INTO class_meetings (org_id, session_id, class_id, name, age_min, age_max, capacity, location, starts_at, ends_at)
     SELECT $1::uuid, $2::uuid, $3::uuid, 'Art Camp', 5, 15, 20, 'Studio 5',
            (d::timestamp + time '09:00') AT TIME ZONE 'UTC',
            (d::timestamp + time '12:00') AT TIME ZONE 'UTC'
       FROM generate_series('2027-04-05'::date, '2027-04-23'::date, interval '1 day') AS d
      WHERE extract(isodow FROM d) <= 5`,
    [orgId, classId, seriesId],
  );

  return seriesId;
}

describe.skipIf(!url)('baseline: the schema a fresh database gets', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_baseline_${tag}`;
  let handle: (Handle & { applied: string[] }) | null = null;

  beforeAll(async () => {
    handle = await createMigratedDatabase(dbName);
  });

  afterAll(async () => {
    await dropDatabase(handle);
  });

  it('applies the baseline and the later migrations, and nothing on a second run', async () => {
    expect(handle?.applied).toEqual([
      '0001_baseline.sql',
      '0002_notification_delete.sql',
      '0003_no_teacher_access.sql',
      '0004_guardian_link_rules.sql',
      '0005_member_removal.sql',
      '0006_instructor_double_booking.sql',
      '0007_instructor_access_window.sql',
      '0008_volunteer_check_in.sql',
      '0009_meeting_participation.sql',
      '0010_staff_rights.sql',
      '0011_class_register.sql',
      '0012_checkin_kiosk.sql',
      '0013_reminder_job.sql',
      '0014_camp_first_keys.sql',
      '0015_membership_checked_once.sql',
      '0016_membership_checked_once_bulk_reads.sql',
    ]);
    expect(await migrate(handle!.pool)).toEqual([]);
  });

  it('refuses a database that recorded the baseline and stopped before the v0.6.0 schema', async () => {
    const short = `buxa_short_${tag}`;
    const root = new pg.Pool(poolConfigFor(requireDatabaseUrl()));
    root.on('error', () => {});
    await root.query(`CREATE DATABASE "${short}"`);
    const parsed = new URL(requireDatabaseUrl());
    parsed.pathname = `/${short}`;
    const pool = new pg.Pool(poolConfigFor(parsed.toString()));
    pool.on('error', () => {});
    try {
      await pool.query('CREATE TABLE schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
      await pool.query(`INSERT INTO schema_migrations(name) VALUES ('0001_baseline.sql')`);

      await expect(migrate(pool)).rejects.toThrow(/stopped before the v0\.6\.0 schema/);
    } finally {
      await dropDatabase({ root, pool, dbName: short });
    }
  });

  it('a second run applies nothing', async () => {
    if (!handle) {
      return;
    }
    expect(await migrate(handle.pool)).toEqual([]);
  });

  it('class meetings have external_key (migration 0019 end state)', async () => {
    if (!handle) {
      return;
    }
    const { rows } = await handle.pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'class_meetings' AND column_name = 'external_key'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('orgs have no clock_format (migration 0020 end state)', async () => {
    if (!handle) {
      return;
    }
    const { rows } = await handle.pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'orgs' AND column_name = 'clock_format'`,
    );
    expect(rows).toHaveLength(0);
  });

  it('the camp gate tables are forced under row-level security (migration 0068 end state)', async () => {
    if (!handle) {
      return;
    }
    const { rows } = await handle.pool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE relname IN ('camp_gates', 'gate_verification_codes', 'device_tokens')`,
    );
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.relrowsecurity, row.relname).toBe(true);
      expect(row.relforcerowsecurity, row.relname).toBe(true);
    }
  });
});

describe.skipIf(!url)('registration lifecycle rules (migration 0054 end state)', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_lifecycle_${tag}`;
  let handle: Handle | null = null;
  let confirmedId = '';
  let pendingId = '';

  beforeAll(async () => {
    const created = await createMigratedDatabase(dbName);
    handle = created;
    const { orgId, formId } = await seedClassAndForm(created.pool, tag, 'Live session');
    const pending = await created.pool.query<{ id: string }>(
      `INSERT INTO registrations (org_id, form_id, form_version, answers, status)
       VALUES ($1, $2, 1, '{"standard":{},"custom":{}}'::jsonb, 'pending') RETURNING id`,
      [orgId, formId],
    );
    pendingId = pending.rows[0].id;
    const confirmed = await created.pool.query<{ id: string }>(
      `INSERT INTO registrations (org_id, form_id, form_version, answers, status, confirmed_at)
       VALUES ($1, $2, 1, '{"standard":{},"custom":{}}'::jsonb, 'confirmed', now()) RETURNING id`,
      [orgId, formId],
    );
    confirmedId = confirmed.rows[0].id;
  });

  afterAll(async () => {
    await dropDatabase(handle);
  });

  it('a new registration is unarchived and not withdrawn', async () => {
    if (!handle) {
      return;
    }
    const before = await handle.pool.query<{
      id: string;
      status: string;
      archived_at: Date | null;
      withdrawn_at: Date | null;
    }>(`SELECT id, status, archived_at, withdrawn_at FROM registrations ORDER BY status`);
    expect(before.rows.map(r => [r.id, r.status, r.archived_at, r.withdrawn_at])).toEqual([
      [confirmedId, 'confirmed', null, null],
      [pendingId, 'pending', null, null],
    ]);
  });

  it('the status check allows withdrawn, and a confirmation time must match the status', async () => {
    if (!handle) {
      return;
    }
    // A confirmed registration that is withdrawn keeps its confirmation time; a pending one cannot claim a confirmation time.
    await handle.pool.query(`UPDATE registrations SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1`, [
      confirmedId,
    ]);
    await expect(
      handle.pool.query(`UPDATE registrations SET status = 'withdrawn' WHERE id = $1`, [pendingId]),
    ).rejects.toThrow(/registrations_confirmation_check/);
    await expect(
      handle.pool.query(`UPDATE registrations SET status = 'pending', confirmed_at = now() WHERE id = $1`, [pendingId]),
    ).rejects.toThrow(/registrations_confirmation_check/);
  });
});

describe.skipIf(!url)('class series and enrolment keys (migrations 0060 and 0061 end state)', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_keys_${tag}`;
  let handle: Handle | null = null;
  let orgId = '';
  let classId = '';
  let seriesId = '';
  let childA = '';
  let childB = '';
  let childC = '';
  let formId = '';
  let householdId = '';
  let firstOccurrence = '';
  let laterOccurrence = '';
  let fifthOccurrence = '';

  beforeAll(async () => {
    const created = await createMigratedDatabase(dbName);
    handle = created;
    const pool = created.pool;
    const seeded = await seedClassAndForm(pool, tag, 'Summer 2027');
    orgId = seeded.orgId;
    classId = seeded.classId;
    formId = seeded.formId;
    seriesId = await seedArtCampSeries(pool, orgId, classId);

    const people = await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
       VALUES ($1, 'Ada', 'Lovelace', '1985-06-15', '+1 555 0100'), ($1, 'Ben', 'Holt', '2012-06-15', '+1 555 0100'), ($1, 'Cleo', 'Park', '2012-06-15', '+1 555 0100') RETURNING id`,
      [orgId],
    );
    [childA, childB, childC] = people.rows.map(r => r.id);
    const occurrences = await pool.query<{ id: string }>(
      `SELECT id FROM class_meetings WHERE org_id = $1 ORDER BY starts_at`,
      [orgId],
    );
    [firstOccurrence, laterOccurrence] = occurrences.rows.map(r => r.id);
    fifthOccurrence = occurrences.rows[4].id;
    const enrolmentA = await pool.query<{ id: string }>(
      `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES ($1, $2, $3, $4, 'enrolled') RETURNING id`,
      [orgId, firstOccurrence, seriesId, childA],
    );
    await pool.query(
      `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES ($1, $2, $3, $4, 'waitlisted')`,
      [orgId, laterOccurrence, seriesId, childB],
    );
    const household = await pool.query<{ id: string }>(
      `INSERT INTO households (org_id, name) VALUES ($1, 'Park household') RETURNING id`,
      [orgId],
    );
    householdId = household.rows[0].id;
    await pool.query(
      `INSERT INTO seat_holds (org_id, class_meeting_id, class_id, household_id, person_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '1 hour')`,
      [orgId, fifthOccurrence, seriesId, householdId, childC],
    );
    const registration = await pool.query<{ id: string }>(
      `INSERT INTO registrations (org_id, form_id, form_version, answers, status)
       VALUES ($1, $2, 1, '{"standard":{},"custom":{}}'::jsonb, 'pending') RETURNING id`,
      [orgId, formId],
    );
    await pool.query(
      `INSERT INTO registration_classes (org_id, registration_id, class_meeting_id, person_id, enrolment_id, class_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [orgId, registration.rows[0].id, firstOccurrence, childA, enrolmentA.rows[0].id, seriesId],
    );
  });

  afterAll(async () => {
    await dropDatabase(handle);
  });

  it('gives every enrolment, hold and place the series of its occurrence, and keeps the occurrence as the anchor', async () => {
    if (!handle) {
      return;
    }
    const rows = await handle.pool.query<{ table_name: string; series: string; anchored: string; n: string }>(
      `SELECT 'enrolments' AS table_name, e.class_id::text AS series, count(*) FILTER (WHERE s.class_id = e.class_id)::text AS anchored, count(*)::text AS n
         FROM enrolments e JOIN class_meetings s ON s.id = e.class_meeting_id GROUP BY e.class_id
       UNION ALL
       SELECT 'seat_holds', h.class_id::text, count(*) FILTER (WHERE s.class_id = h.class_id)::text, count(*)::text
         FROM seat_holds h JOIN class_meetings s ON s.id = h.class_meeting_id GROUP BY h.class_id
       UNION ALL
       SELECT 'registration_classes', r.class_id::text, count(*) FILTER (WHERE s.class_id = r.class_id)::text, count(*)::text
         FROM registration_classes r JOIN class_meetings s ON s.id = r.class_meeting_id GROUP BY r.class_id`,
    );
    expect(rows.rows.map(r => r.table_name).sort()).toEqual(['enrolments', 'registration_classes', 'seat_holds']);
    for (const row of rows.rows) {
      expect(row.series).toBe(seriesId);
      expect(row.anchored).toBe(row.n);
    }
  });

  it('turns the Art Camp into one series with weekdays Monday to Friday, and every occurrence keeps its own date', async () => {
    if (!handle) {
      return;
    }
    const series = await handle.pool.query<{ weekdays: number[]; capacity: number; starts: string; ends: string }>(
      `SELECT weekdays, capacity, to_char(series_starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS starts,
              to_char(series_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS ends
         FROM classes WHERE id = $1`,
      [seriesId],
    );
    expect(series.rows[0]).toEqual({
      weekdays: [1, 2, 3, 4, 5],
      capacity: 20,
      starts: '2027-04-05T09:00',
      ends: '2027-04-23T12:00',
    });
    const occurrences = await handle.pool.query<{ n: string; in_series: string; active: string }>(
      `SELECT count(*) AS n,
              count(*) FILTER (WHERE class_id = $2) AS in_series,
              count(*) FILTER (WHERE status = 'active') AS active
         FROM class_meetings WHERE session_id = $1`,
      [classId, seriesId],
    );
    expect(occurrences.rows[0]).toEqual({ n: '15', in_series: '15', active: '15' });
  });

  it('gives a row written by the release that is still running its own one-occurrence series', async () => {
    if (!handle) {
      return;
    }
    const inserted = await handle.pool.query<{ class_id: string }>(
      `INSERT INTO class_meetings (org_id, session_id, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, '2027-05-01 09:00+00', '2027-05-01 10:00+00', 'Hall', 8)
       RETURNING class_id`,
      [orgId, classId],
    );
    const row = await handle.pool.query<{ weekdays: number[]; name: string }>(
      `SELECT weekdays, name FROM classes WHERE id = $1`,
      [inserted.rows[0].class_id],
    );
    expect(row.rows[0].weekdays).toEqual([6]);
    expect(row.rows[0].name).toBe('Summer 2027');
  });

  it('refuses a cancelled occurrence without its time and reason, and accepts one with both', async () => {
    if (!handle) {
      return;
    }
    await expect(
      handle.pool.query(`UPDATE class_meetings SET status = 'cancelled' WHERE id = $1`, [firstOccurrence]),
    ).rejects.toThrow(/class_meetings_status_shape/);
    await handle.pool.query(
      `UPDATE class_meetings SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Public holiday' WHERE id = $1`,
      [firstOccurrence],
    );
    const after = await handle.pool.query<{ status: string; cancel_reason: string }>(
      `SELECT status, cancel_reason FROM class_meetings WHERE id = $1`,
      [firstOccurrence],
    );
    expect(after.rows[0]).toEqual({ status: 'cancelled', cancel_reason: 'Public holiday' });
    await handle.pool.query(
      `UPDATE class_meetings SET status = 'active', cancelled_at = NULL, cancel_reason = NULL WHERE id = $1`,
      [firstOccurrence],
    );
  });

  it('enrols a child once in the series: a second place for the same child in another day is refused', async () => {
    if (!handle) {
      return;
    }
    await expect(
      handle.pool.query(
        `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status) VALUES ($1, $2, $3, $4, 'enrolled')`,
        [orgId, laterOccurrence, seriesId, childA],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'enrolments_one_active_series_idx' });
  });

  it('holds one place per child in the series', async () => {
    if (!handle) {
      return;
    }
    await expect(
      handle.pool.query(
        `INSERT INTO seat_holds (org_id, class_meeting_id, class_id, household_id, person_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '1 hour')`,
        [orgId, laterOccurrence, seriesId, householdId, childC],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'seat_holds_one_active_series_person_idx' });
  });

  it('counts capacity per series: the camp size cannot drop below the places taken (one enrolment and one live hold)', async () => {
    if (!handle) {
      return;
    }
    await expect(handle.pool.query(`UPDATE classes SET capacity = 1 WHERE id = $1`, [seriesId])).rejects.toMatchObject({
      code: '23514',
      constraint: 'class_series_capacity_floor',
    });
    await handle.pool.query(`UPDATE classes SET capacity = 2 WHERE id = $1`, [seriesId]);
    const after = await handle.pool.query<{ capacity: number }>(`SELECT capacity FROM classes WHERE id = $1`, [
      seriesId,
    ]);
    expect(after.rows[0].capacity).toBe(2);
  });

  it('cancelling one occurrence leaves the series, its places and the other occurrences intact', async () => {
    if (!handle) {
      return;
    }
    await handle.pool.query(
      `UPDATE class_meetings SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Holiday' WHERE id = $1`,
      [firstOccurrence],
    );
    const enrolled = await handle.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM enrolments WHERE class_id = $1 AND status = 'enrolled'`,
      [seriesId],
    );
    expect(enrolled.rows[0].n).toBe('1');
    const active = await handle.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM class_meetings WHERE class_id = $1 AND status = 'active'`,
      [seriesId],
    );
    expect(active.rows[0].n).toBe('14');
    await handle.pool.query(
      `UPDATE class_meetings SET status = 'active', cancelled_at = NULL, cancel_reason = NULL WHERE id = $1`,
      [firstOccurrence],
    );
  });

  it("refuses an enrolment in another series whose occurrence overlaps one of this child's active days", async () => {
    if (!handle) {
      return;
    }
    const pottery = await handle.pool.query<{ id: string }>(
      `INSERT INTO sessions (org_id, name) VALUES ($1, 'Pottery') RETURNING id`,
      [orgId],
    );
    const session = await handle.pool.query<{ id: string }>(
      `INSERT INTO class_meetings (org_id, session_id, name, capacity, location, starts_at, ends_at)
       VALUES ($1, $2, 'Pottery', 10, 'Kiln', '2027-04-05 10:30+00', '2027-04-05 11:30+00') RETURNING id`,
      [orgId, pottery.rows[0].id],
    );
    await expect(
      handle.pool.query(
        `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status)
         SELECT $1::uuid, $2::uuid, class_id, $3::uuid, 'enrolled' FROM class_meetings WHERE id = $2::uuid`,
        [orgId, session.rows[0].id, childA],
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'enrolments_series_overlap' });
    await handle.pool.query(
      `INSERT INTO enrolments (org_id, class_meeting_id, class_id, person_id, status)
       SELECT $1::uuid, $2::uuid, class_id, $3::uuid, 'enrolled' FROM class_meetings WHERE id = $2::uuid`,
      [orgId, session.rows[0].id, childC],
    );
  });

  it('refuses a meeting for a child that overlaps one they are already scheduled in, unless the enrolment is overridden', async () => {
    if (!handle) {
      return;
    }
    const pool = handle.pool;
    const pottery = await pool.query<{ id: string }>(
      `INSERT INTO sessions (org_id, name) VALUES ($1, 'Pottery participants') RETURNING id`,
      [orgId],
    );
    const potteryMeeting = await pool.query<{ id: string }>(
      `INSERT INTO class_meetings (org_id, session_id, name, capacity, location, starts_at, ends_at)
       VALUES ($1, $2, 'Pottery participants', 10, 'Wheel room', '2027-04-05 10:30+00', '2027-04-05 11:30+00') RETURNING id`,
      [orgId, pottery.rows[0].id],
    );
    // A meeting of the seeded series that overlaps the pottery meeting: the child is scheduled there through enrolmentA.
    const seriesMeeting = await pool.query<{ id: string }>(
      `SELECT id FROM class_meetings
        WHERE org_id = $1 AND class_id = $2 AND status = 'active'
          AND tstzrange(starts_at, ends_at) && tstzrange('2027-04-05 10:30+00', '2027-04-05 11:30+00')
        LIMIT 1`,
      [orgId, seriesId],
    );
    const enrolment = await pool.query<{ id: string }>(
      `SELECT id FROM enrolments WHERE org_id = $1 AND person_id = $2 AND status = 'enrolled'`,
      [orgId, childA],
    );
    expect(seriesMeeting.rows).toHaveLength(1);
    // Already there: enrolling the child scheduled them in every day of the class.
    const scheduled = await pool.query(
      `SELECT 1 FROM meeting_participants WHERE org_id = $1 AND meeting_id = $2 AND person_id = $3`,
      [orgId, seriesMeeting.rows[0].id, childA],
    );
    expect(scheduled.rows).toHaveLength(1);

    await expect(
      pool.query(
        `INSERT INTO meeting_participants (org_id, meeting_id, person_id, enrolment_id) VALUES ($1, $2, $3, $4)`,
        [orgId, potteryMeeting.rows[0].id, childA, enrolment.rows[0].id],
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'meeting_participants_overlap' });

    await pool.query(
      `UPDATE enrolments SET overridden = true, override_reason = 'Parent asked for both' WHERE id = $1`,
      [enrolment.rows[0].id],
    );
    try {
      await pool.query(
        `INSERT INTO meeting_participants (org_id, meeting_id, person_id, enrolment_id) VALUES ($1, $2, $3, $4)`,
        [orgId, potteryMeeting.rows[0].id, childA, enrolment.rows[0].id],
      );
    } finally {
      await pool.query(`DELETE FROM meeting_participants WHERE org_id = $1 AND meeting_id = $2 AND person_id = $3`, [
        orgId,
        potteryMeeting.rows[0].id,
        childA,
      ]);
      await pool.query(`UPDATE enrolments SET overridden = false, override_reason = NULL WHERE id = $1`, [
        enrolment.rows[0].id,
      ]);
    }
  });

  it('records attendance only for a child who is scheduled in that meeting', async () => {
    if (!handle) {
      return;
    }
    const pool = handle.pool;
    const scheduled = await pool.query<{ id: string }>(
      `SELECT meeting_id AS id FROM meeting_participants WHERE org_id = $1 AND person_id = $2 LIMIT 1`,
      [orgId, childA],
    );
    expect(scheduled.rows).toHaveLength(1);
    await pool.query(
      `INSERT INTO meeting_attendance (org_id, meeting_id, person_id, status) VALUES ($1, $2, $3, 'present')`,
      [orgId, scheduled.rows[0].id, childA],
    );

    await expect(
      pool.query(
        `INSERT INTO meeting_attendance (org_id, meeting_id, person_id, status) VALUES ($1, $2, $3, 'present')`,
        [orgId, laterOccurrence, childB],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('keeps only the attended days of a place that is cancelled', async () => {
    if (!handle) {
      return;
    }
    const pool = handle.pool;
    const days = async () =>
      (
        await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM meeting_participants WHERE org_id = $1 AND person_id = $2`,
          [orgId, childA],
        )
      ).rows[0].n;
    expect(await days()).toBeGreaterThan(1);
    await pool.query(
      `UPDATE enrolments SET status = 'cancelled', cancelled_at = now() WHERE org_id = $1 AND person_id = $2 AND class_id = $3`,
      [orgId, childA, seriesId],
    );
    // The one day recorded above stays, as history. (childA also holds nothing else.)
    expect(await days()).toBe(1);
  });
});

describe.skipIf(!url)('same-location overlaps are refused in the database (migration 0067 end state)', () => {
  const tag = randomBytes(4).toString('hex');
  const dbName = `buxa_location_rule_${tag}`;
  let handle: Handle | null = null;
  let orgId = '';
  let classId = '';

  const addDay = (pool: pg.Pool, name: string, location: string, startsAt: string, endsAt: string) =>
    pool.query(
      `INSERT INTO class_meetings (org_id, session_id, name, capacity, location, starts_at, ends_at) VALUES ($1, $2, $3, 10, $4, $5, $6)`,
      [orgId, classId, name, location, startsAt, endsAt],
    );

  beforeAll(async () => {
    const created = await createMigratedDatabase(dbName);
    handle = created;
    const seeded = await seedClassAndForm(created.pool, tag, 'Summer 2027');
    orgId = seeded.orgId;
    classId = seeded.classId;
    // Overlapping in time, but in different locations: allowed.
    await addDay(created.pool, 'Pottery', 'Studio', '2027-07-05T23:00:00Z', '2027-07-06T02:00:00Z');
    await addDay(created.pool, 'Swim', 'Pool', '2027-07-06T00:00:00Z', '2027-07-06T03:00:00Z');
  });

  afterAll(async () => {
    await dropDatabase(handle);
  });

  it('keeps the overlapping pair in two locations, both active', async () => {
    if (!handle) {
      return;
    }
    const rows = await handle.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM class_meetings WHERE status = 'active'`,
    );
    expect(rows.rows[0].n).toBe('2');
  });

  it('refuses a new day in the same location, even with different case and spacing, and names the constraint', async () => {
    if (!handle) {
      return;
    }
    await expect(
      addDay(handle.pool, 'Choir', ' STUDIO ', '2027-07-06T00:30:00Z', '2027-07-06T01:30:00Z'),
    ).rejects.toMatchObject({
      code: '23P01',
      constraint: 'class_meetings_location_overlap',
    });
  });

  it('allows a cancelled day to overlap, and a day that only touches', async () => {
    if (!handle) {
      return;
    }
    await handle.pool.query(
      `INSERT INTO class_meetings (org_id, session_id, name, capacity, location, starts_at, ends_at, status, cancel_reason, cancelled_at)
       VALUES ($1, $2, 'Choir', 10, 'Studio', '2027-07-06T00:30:00Z', '2027-07-06T01:30:00Z', 'cancelled', 'Holiday', now())`,
      [orgId, classId],
    );
    await addDay(handle.pool, 'Yoga', 'Studio', '2027-07-06T02:00:00Z', '2027-07-06T03:00:00Z');
  });
});
