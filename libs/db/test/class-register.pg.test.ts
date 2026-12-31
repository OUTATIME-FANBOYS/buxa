import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Migration 0011 (#501): who may mark class attendance, and schedules that start on the day a camper joins. Needs DATABASE_URL.
const url = process.env.DATABASE_URL;
const DENIED = /permission denied|row-level security/;

describe.skipIf(!url)('class register (database rules)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let session = '';
  let classId = '';
  let owner = '';
  let staff = '';
  let instructor = '';
  let other = '';
  let viewer = '';
  let instructorPerson = '';
  let camper = '';
  /** Class days by camp day offset from today. */
  const days: Record<string, string> = {};
  const users: string[] = [];

  const one = async (sql: string, params: unknown[]): Promise<string> =>
    (await pool.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async (name: string, role: string): Promise<string> => {
    const id = await one(`INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`, [`${name}-${tag}@t.test`]);
    users.push(id);
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [camp, id, role]);

    return id;
  };
  const person = async (role: string, userId: string | null = null): Promise<string> => {
    const id = await one(
      `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone)
       VALUES ($1, 'Test', $2, $3, '1990-01-01', '555-0100') RETURNING id`,
      [camp, role, userId],
    );
    await pool.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [camp, id, role]);

    return id;
  };
  const addDay = async (offset: number): Promise<string> => {
    const id = await one(
      `INSERT INTO class_days (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, $3, date_trunc('day', now(), 'UTC') + make_interval(days => $4, hours => 12),
               date_trunc('day', now(), 'UTC') + make_interval(days => $4, hours => 13), $5, 10) RETURNING id`,
      [camp, session, classId || null, offset, `Room ${offset}`],
    );
    days[offset] = id;

    return id;
  };
  const enrol = async (personId: string, status = 'enrolled'): Promise<string> =>
    one(`INSERT INTO enrolments (org_id, class_day_id, person_id, status) VALUES ($1, $2, $3, $4) RETURNING id`, [
      camp,
      days[0],
      personId,
      status,
    ]);
  const scheduled = async (personId: string): Promise<string[]> => {
    const { rows } = await pool.query<{ class_day_id: string }>(
      'SELECT class_day_id FROM class_day_participants WHERE org_id = $1 AND person_id = $2',
      [camp, personId],
    );

    return Object.keys(days)
      .filter(offset => rows.some(r => r.class_day_id === days[offset]))
      .sort((a, b) => Number(a) - Number(b));
  };
  const run = async (userId: string, sql: string, params: unknown[]): Promise<number | 'denied'> => {
    try {
      return (await withOrg(pool, userId, camp, db => db.query(sql, params))).rowCount ?? 0;
    } catch (error) {
      if (error instanceof Error && DENIED.test(error.message)) {
        return 'denied';
      }
      throw error;
    }
  };
  const mark = (userId: string, offset: number, status = 'present') =>
    run(
      userId,
      `INSERT INTO class_day_attendance (org_id, class_day_id, person_id, status, recorded_by)
       VALUES ($1, $2, $3, $4, current_user_id())
       ON CONFLICT (org_id, class_day_id, person_id) DO UPDATE SET status = EXCLUDED.status, recorded_by = EXCLUDED.recorded_by`,
      [camp, days[offset], camper, status],
    );

  beforeAll(async () => {
    await migrate(pool);
    camp = await one(`INSERT INTO orgs (name, slug, timezone) VALUES ('Reg', $1, 'UTC') RETURNING id`, [`reg-${tag}`]);
    session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Summer') RETURNING id`, [camp]);
    const first = await addDay(-1);
    classId = await one('SELECT class_id AS id FROM class_days WHERE id = $1', [first]);
    await addDay(0);
    await addDay(1);
    owner = await user('owner', 'owner');
    staff = await user('staff', 'staff');
    instructor = await user('instructor', 'viewer');
    other = await user('other', 'viewer');
    viewer = await user('viewer', 'viewer');
    instructorPerson = await person('instructor', instructor);
    await person('instructor', other);
    for (const meeting of Object.values(days)) {
      await pool.query('INSERT INTO class_day_instructors (org_id, class_day_id, person_id) VALUES ($1, $2, $3)', [
        camp,
        meeting,
        instructorPerson,
      ]);
    }
    camper = await person('camper');
    // In the class since before its first day.
    await pool.query(
      `INSERT INTO enrolments (org_id, class_day_id, person_id, status, enrolled_at)
       VALUES ($1, $2, $3, 'enrolled', now() - interval '7 days')`,
      [camp, days[0], camper],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [camp]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]).catch(() => {});
    await pool.end();
  });

  it('staff and above mark today and earlier days, never a day ahead', async () => {
    expect(await mark(staff, -1)).toBe(1);
    expect(await mark(owner, 0)).toBe(1);
    expect(await mark(owner, 1)).toBe('denied');
  });

  it('an instructor marks its own class on the day only', async () => {
    expect(await mark(instructor, 0, 'absent')).toBe(1);
    expect(await mark(instructor, -1, 'absent')).toBe('denied');
    expect(await mark(instructor, 1)).toBe('denied');
  });

  it('refuses another instructor and a plain viewer', async () => {
    for (const userId of [other, viewer]) {
      expect(await mark(userId, 0, 'excused')).toBe('denied');
      expect(await run(userId, 'DELETE FROM class_day_attendance WHERE class_day_id = $1', [days[0]])).toBe(0);
    }
  });

  it('refuses a mark in another name', async () => {
    expect(
      await run(staff, 'UPDATE class_day_attendance SET recorded_by = $2 WHERE class_day_id = $1', [days[0], owner]),
    ).toBe('denied');
  });

  it('refuses an instructor outside its access dates', async () => {
    await pool.query(
      `INSERT INTO class_instructor_windows (org_id, class_id, person_id, ends_on) VALUES ($1, $2, $3, current_date - 2)`,
      [camp, classId, instructorPerson],
    );
    try {
      // The window policy of 0007 hides the row, and the new one would refuse it.
      expect(await mark(instructor, 0, 'present')).toBe('denied');
    } finally {
      await pool.query('DELETE FROM class_instructor_windows WHERE class_id = $1', [classId]);
    }
  });

  it('lets no one write participants directly', async () => {
    expect(await run(owner, 'DELETE FROM class_day_participants WHERE class_day_id = $1', [days[0]])).toBe('denied');
  });

  it('schedules a camper who joins mid-session from that day, also for days added later', async () => {
    const late = await person('camper');
    const enrolment = await enrol(late);
    expect(await scheduled(late)).toEqual(['0', '1']);
    await addDay(2);
    await addDay(-2);
    expect(await scheduled(late)).toEqual(['0', '1', '2']);
    expect(await scheduled(camper)).toEqual(['-2', '-1', '0', '1', '2']);

    // A day moved before the join day leaves the schedule.
    await pool.query(
      `UPDATE class_days SET starts_at = starts_at - interval '10 days', ends_at = ends_at - interval '10 days'
        WHERE id = $1`,
      [days[2]],
    );
    expect(await scheduled(late)).toEqual(['0', '1']);
    await pool.query(`UPDATE enrolments SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [enrolment]);
  });

  it('counts a waitlisted camper as joining when promoted', async () => {
    const waiting = await person('camper');
    const enrolment = await enrol(waiting, 'waitlisted');
    await pool.query(`UPDATE enrolments SET created_at = now() - interval '7 days' WHERE id = $1`, [enrolment]);
    await pool.query(`UPDATE enrolments SET status = 'enrolled' WHERE id = $1`, [enrolment]);
    expect(await scheduled(waiting)).toEqual(['0', '1']);
  });
});
