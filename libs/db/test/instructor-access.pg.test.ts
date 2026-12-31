import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';
import { memberOf } from './support';

// What an instructor reads (migration 0005): the campers of the classes it teaches, never registration answers or files.
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('instructor read access', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomUUID().slice(0, 8);
  let org: string;
  let owner: string;
  let staff: string;
  let viewer: string;
  let teacher: string;
  let parent: string;
  const id: Record<string, string> = {};
  const users: string[] = [];

  const one = async (sql: string, params: unknown[]) => (await pool.query<{ id: string }>(sql, params)).rows[0]?.id;

  const person = (name: string, userId: string | null = null) =>
    one(
      `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone, emergency_contact_name, emergency_contact_phone)
       VALUES ($1, $2, 'Fx', $3, '2015-01-01', '+1 555 0100', 'Em', '+1 555 0101') RETURNING id`,
      [org, name, userId],
    );

  const role = (name: string, value: string) =>
    pool.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [org, id[name], value]);

  const user = async (name: string) => {
    const created = await one(`INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`, [
      `${name}-${tag}@instructor.test`,
    ]);
    users.push(created);

    return created;
  };

  /** A series with one day today, taught by the given people. */
  const makeClass = async (session: string, name: string, hour: number, teachers: string[]) => {
    const series = await one(
      `INSERT INTO classes (org_id, session_id, name, capacity, location, weekdays, series_starts_at, series_ends_at)
       VALUES ($1, $2, $3, 20, $3, ARRAY[1]::smallint[], now(), now() + interval '1 hour') RETURNING id`,
      [org, session, name],
    );
    const day = await one(
      `INSERT INTO class_days (org_id, session_id, class_id, name, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, $3, $4, date_trunc('day', now()) + $5 * interval '1 hour',
               date_trunc('day', now()) + $5 * interval '1 hour' + interval '30 minutes', $4, 20) RETURNING id`,
      [org, session, series, name, hour],
    );
    for (const t of teachers) {
      await pool.query('INSERT INTO class_day_instructors (org_id, class_day_id, person_id) VALUES ($1, $2, $3)', [
        org,
        day,
        id[t],
      ]);
    }
    id[`series:${name}`] = series;
    id[`day:${name}`] = day;
  };

  const enrol = (name: string, cls: string, status = 'enrolled') =>
    pool.query(
      'INSERT INTO enrolments (org_id, class_day_id, class_id, person_id, status) VALUES ($1, $2, $3, $4, $5)',
      [org, id[`day:${cls}`], id[`series:${cls}`], id[name], status],
    );

  const register = async (name: string, form: string) => {
    const registration = await one(
      `INSERT INTO registrations (org_id, form_id, form_version, answers) VALUES ($1, $2, 1, '{"allergy":"nuts"}') RETURNING id`,
      [org, form],
    );
    await pool.query(
      `INSERT INTO registration_classes (org_id, registration_id, class_day_id, class_id, person_id, enrolment_id, payment_note)
       SELECT org_id, $1, class_day_id, class_id, person_id, id, 'cash' FROM enrolments WHERE org_id = $2 AND person_id = $3 LIMIT 1`,
      [registration, org, id[name]],
    );
    await pool.query(
      `INSERT INTO registration_files (org_id, registration_id, field_key, name, content_type, size_bytes, bytes)
       VALUES ($1, $2, 'immunisation', $3 || '.pdf', 'application/pdf', 1, convert_to('BXE1', 'UTF8') || decode(repeat('00', 90), 'hex'))`,
      [org, registration, name],
    );
  };

  /** One column of what the user reads in the camp. */
  const read = <T = string>(userId: string, sql: string) =>
    withOrg(pool, userId, org, async db => (await db.query<{ v: T }>(sql)).rows.map(r => r.v));
  const names = (userId: string) => read(userId, 'SELECT given_name AS v FROM people ORDER BY 1');
  const registrationsOf = (userId: string) =>
    Promise.all([
      read(
        userId,
        'SELECT p.given_name AS v FROM registration_classes rc JOIN people p ON p.id = rc.person_id ORDER BY 1',
      ),
      read(userId, `SELECT answers->>'allergy' AS v FROM registrations`),
      read(userId, "SELECT replace(name, '.pdf', '') AS v FROM registration_files ORDER BY 1"),
    ]);

  beforeAll(async () => {
    await migrate(pool);
    org = await one(`INSERT INTO orgs (name, slug) VALUES ('Instructor Camp', $1) RETURNING id`, [`instructor-${tag}`]);
    owner = await memberOf(pool, org, 'owner');
    staff = await memberOf(pool, org, 'staff');
    viewer = await memberOf(pool, org, 'viewer');
    teacher = await memberOf(pool, org, 'viewer');
    parent = await user('parent');

    id.teacher = await person('teacher', teacher);
    for (const name of ['cohost', 'other-teacher', 'mine', 'sibling', 'waiting', 'dropped', 'other', 'closed']) {
      id[name] = await person(name);
    }
    for (const name of ['guardian', 'parent']) {
      id[name] = await person(name);
      await role(name, 'guardian');
    }
    for (const name of ['teacher', 'cohost', 'other-teacher']) {
      await role(name, 'instructor');
    }

    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Summer') RETURNING id`, [org]);
    await makeClass(session, 'art', 1, ['teacher', 'cohost']);
    await makeClass(session, 'swim', 3, ['other-teacher']);
    await makeClass(session, 'old', 5, ['teacher']);
    await pool.query(
      `INSERT INTO class_instructor_windows (org_id, class_id, person_id, ends_on) VALUES ($1, $2, $3, '2020-01-01')`,
      [org, id['series:old'], id.teacher],
    );
    await enrol('mine', 'art');
    await enrol('waiting', 'art', 'waitlisted');
    await enrol('dropped', 'art');
    await enrol('other', 'swim');
    await enrol('sibling', 'swim');
    await enrol('closed', 'old');
    await pool.query(
      `INSERT INTO class_day_attendance (org_id, class_day_id, person_id, status) VALUES ($1, $2, $3, 'present')`,
      [org, id['day:art'], id.dropped],
    );
    await pool.query(
      `UPDATE enrolments SET status = 'cancelled', cancelled_at = now() WHERE org_id = $1 AND person_id = $2`,
      [org, id.dropped],
    );

    // mine has a guardian who collects; sibling is the child of `parent`, who signs in as a guardian.
    for (const [child, adult] of [
      ['mine', 'guardian'],
      ['sibling', 'parent'],
    ]) {
      const household = await one('INSERT INTO households (org_id, name) VALUES ($1, $2) RETURNING id', [org, child]);
      for (const [member, isGuardian] of [
        [child, false],
        [adult, true],
      ] as const) {
        await pool.query(
          `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
           VALUES ($1, $2, $3, 'x', $4, $4)`,
          [org, household, id[member], isGuardian],
        );
      }
    }
    await pool.query('INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)', [
      org,
      parent,
      id.parent,
    ]);

    const form = await one(
      `INSERT INTO registration_forms (org_id, name, draft_name) VALUES ($1, 'Form', 'Form') RETURNING id`,
      [org],
    );
    await pool.query(
      `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES ($1, $2, 1, '[]')`,
      [org, form],
    );
    for (const name of ['mine', 'other', 'sibling']) {
      await register(name, form);
    }
    for (const name of ['mine', 'other']) {
      await pool.query(
        `INSERT INTO check_ins (org_id, person_id, checked_in_at, method) VALUES ($1, $2, now(), 'manual')`,
        [org, id[name]],
      );
    }
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [org]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]).catch(() => {});
    await pool.end();
  });

  it('reads itself, its campers and its co-instructor, and nobody else', async () => {
    // Not the waitlisted camper, the other class, the class outside its dates, or any guardian.
    expect(await names(teacher)).toEqual(['cohost', 'dropped', 'mine', 'teacher']);
    expect(
      await read(
        teacher,
        `SELECT concat_ws(' ', date_of_birth::text, emergency_contact_name) AS v FROM people WHERE given_name = 'mine'`,
      ),
    ).toEqual(['2015-01-01 Em']);
    expect(await read(teacher, 'SELECT person_id AS v FROM check_ins')).toEqual([id.mine]);
    // The co-instructor is a name only: none of its other records.
    expect(await read(teacher, 'SELECT person_id AS v FROM household_members')).toEqual([id.mine]);
  });

  it('counts every place in its own classes, and none in others', async () => {
    expect(await read<number>(teacher, `SELECT series_seats_taken('${id['series:art']}') AS v`)).toEqual([1]);
    expect(await read(teacher, 'SELECT status AS v FROM enrolments ORDER BY 1')).toEqual([
      'cancelled',
      'enrolled',
      'waitlisted',
    ]);
  });

  it('reads no registration, attached file or payment note, while staff and the guardian still do', async () => {
    expect(await registrationsOf(teacher)).toEqual([[], [], []]);
    expect(await read(teacher, 'SELECT payment_note AS v FROM registration_classes')).toEqual([]);
    expect(await registrationsOf(viewer)).toEqual([[], [], []]);
    for (const userId of [owner, staff]) {
      expect(await registrationsOf(userId)).toEqual([
        ['mine', 'other', 'sibling'],
        ['nuts', 'nuts', 'nuts'],
        ['mine', 'other', 'sibling'],
      ]);
    }
    expect((await registrationsOf(parent))[2]).toEqual(['sibling']);
    expect((await registrationsOf(parent))[1]).toEqual(['nuts']);
  });

  it('a viewer without the instructor role still reads everyone', async () => {
    expect(await names(viewer)).toHaveLength(Object.keys(id).filter(k => !k.includes(':')).length);
  });

  it('with the check-in option, also reads the guardians who collect its campers', async () => {
    await pool.query(
      `INSERT INTO member_options (org_id, user_id, option_key) VALUES ($1, $2, 'instructor.check_in_out')`,
      [org, teacher],
    );
    expect(await names(teacher)).toEqual(['cohost', 'dropped', 'guardian', 'mine', 'teacher']);
    await pool.query('DELETE FROM member_options WHERE org_id = $1', [org]);
  });

  it('who is also a parent keeps its own child, registration included', async () => {
    await pool.query('INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)', [
      org,
      teacher,
      id.teacher,
    ]);
    const household = await one(`INSERT INTO households (org_id, name) VALUES ($1, 'own') RETURNING id`, [org]);
    await pool.query(
      `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup)
       VALUES ($1, $2, $3, 'x', true, true), ($1, $2, $4, 'x', false, false)`,
      [org, household, id.teacher, id.sibling],
    );
    expect(await names(teacher)).toContain('sibling');
    expect(await registrationsOf(teacher)).toEqual([['sibling'], ['nuts'], ['sibling']]);
    await pool.query('DELETE FROM households WHERE id = $1', [household]);
    await pool.query('DELETE FROM guardian_logins WHERE org_id = $1 AND user_id = $2', [org, teacher]);
  });
});
