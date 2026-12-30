import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { classRegister, markClassAttendance } from './PgClassRegister';

// The class register on real Postgres, as the request role (#501). Needs DATABASE_URL.
const url = process.env.DATABASE_URL;
describe.skipIf(!url)('class register on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = Math.random().toString(36).slice(2, 8);
  let camp = '';
  let staff: Actor;
  let instructor: Actor;
  let today = '';
  let yesterday = '';
  const campers: string[] = [];
  const users: string[] = [];

  const one = async (sql: string, params: unknown[]): Promise<string> =>
    (await pool.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async (name: string, role: Actor['role']): Promise<string> => {
    const id = await one(`INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`, [`${name}-${tag}@t.test`]);
    users.push(id);
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [camp, id, role]);

    return id;
  };
  const person = async (name: string, role: string, userId: string | null = null): Promise<string> => {
    const id = await one(
      `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone)
       VALUES ($1, $2, 'Test', $3, '1990-01-01', '555-0100') RETURNING id`,
      [camp, name, userId],
    );
    await pool.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [camp, id, role]);

    return id;
  };

  beforeAll(async () => {
    await migrate(pool);
    camp = await one(`INSERT INTO orgs (name, slug, timezone) VALUES ('Reg', $1, 'UTC') RETURNING id`, [`svc-${tag}`]);
    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Summer') RETURNING id`, [camp]);
    const addDay = (offset: number, classId: string | null) =>
      one(
        `INSERT INTO class_meetings (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
         VALUES ($1, $2, $3, date_trunc('day', now(), 'UTC') + make_interval(days => $4, hours => 12),
                 date_trunc('day', now(), 'UTC') + make_interval(days => $4, hours => 13), 'Lake', 10) RETURNING id`,
        [camp, session, classId, offset],
      );
    yesterday = await addDay(-1, null);
    today = await addDay(0, await one('SELECT class_id AS id FROM class_meetings WHERE id = $1', [yesterday]));
    staff = { userId: await user('staff', 'staff'), orgId: camp, role: 'staff' };
    instructor = { userId: await user('teacher', 'viewer'), orgId: camp, role: 'viewer', instructor: true };
    const teacher = await person('Tess', 'instructor', instructor.userId);
    for (const meeting of [yesterday, today]) {
      await pool.query('INSERT INTO session_instructors (org_id, class_meeting_id, person_id) VALUES ($1, $2, $3)', [
        camp,
        meeting,
        teacher,
      ]);
    }
    for (const name of ['Ana', 'Ben']) {
      const camper = await person(name, 'camper');
      campers.push(camper);
      await pool.query(
        `INSERT INTO enrolments (org_id, class_meeting_id, person_id, status, enrolled_at)
         VALUES ($1, $2, $3, 'enrolled', now() - interval '7 days')`,
        [camp, today, camper],
      );
    }
    await pool.query(
      `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method)
       VALUES ($1, $2, now(), $3, 'manual')`,
      [camp, campers[0], staff.userId],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [camp]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]).catch(() => {});
    await pool.end();
  });

  const audit = async () =>
    (
      await pool.query<{ data: { personId: string; from: string | null; to: string } }>(
        `SELECT data FROM audit_log WHERE org_id = $1 AND action = 'attendance.class_mark' ORDER BY id`,
        [camp],
      )
    ).rows.map(r => r.data);

  it('starts everyone unmarked, with who has not checked in', async () => {
    const register = await classRegister(pool, instructor, today);
    expect(register.editable).toBe(true);
    expect(register.rows.map(r => [r.name, r.status, r.notCheckedIn])).toEqual([
      ['Ana Test', null, false],
      ['Ben Test', null, true],
    ]);
  });

  it('marks all present without replacing a mark, and audits only what changed', async () => {
    await markClassAttendance(pool, instructor, { meetingId: today, personIds: [campers[1]], status: 'excused' });
    await markClassAttendance(pool, instructor, {
      meetingId: today,
      personIds: campers,
      status: 'present',
      onlyUnmarked: true,
    });
    expect((await classRegister(pool, staff, today)).rows.map(r => r.status)).toEqual(['present', 'excused']);
    expect(await audit()).toEqual([
      { personId: campers[1], from: null, to: 'excused' },
      { personId: campers[0], from: null, to: 'present' },
    ]);
  });

  it('lets an instructor read but not change an earlier day, and staff change it', async () => {
    const input = { meetingId: yesterday, personIds: [campers[0]], status: 'absent' as const };
    expect((await classRegister(pool, instructor, yesterday)).editable).toBe(false);
    await expect(markClassAttendance(pool, instructor, input)).rejects.toMatchObject({ statusCode: 403 });
    await markClassAttendance(pool, staff, input);
    expect((await classRegister(pool, staff, yesterday)).rows[0].status).toBe('absent');
  });

  it('refuses a viewer, and hides the class from an instructor who does not teach it', async () => {
    const viewer: Actor = { userId: staff.userId, orgId: camp, role: 'viewer' };
    await expect(classRegister(pool, viewer, today)).rejects.toMatchObject({ statusCode: 403 });
    const stranger: Actor = { userId: await user('stranger', 'viewer'), orgId: camp, role: 'viewer', instructor: true };
    await expect(classRegister(pool, stranger, today)).rejects.toMatchObject({ statusCode: 404 });
  });
});
