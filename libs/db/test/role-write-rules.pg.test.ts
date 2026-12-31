import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '../src';

// Migrations 0009 and 0010: each role writes and reads only what the app allows it. One table of expectations, run as the
// request role for every role, table and command. Every attempt is rolled back. Needs DATABASE_URL.
const url = process.env.DATABASE_URL;

const ROLES = ['owner', 'admin', 'staff', 'viewer', 'instructor', 'volunteer', 'minor', 'parent'] as const;
type Who = (typeof ROLES)[number];
const ADMINS: Who[] = ['owner', 'admin'];
const STAFF: Who[] = [...ADMINS, 'staff'];
const NONE: Who[] = [];

/** Who may INSERT (i), UPDATE (u) and DELETE (d) each table. A command left out has no expectation here. */
const WRITES: Record<string, { i?: Who[]; u?: Who[]; d?: Who[] }> = {
  people: { i: STAFF, u: STAFF, d: NONE },
  households: { i: STAFF, u: STAFF, d: NONE },
  household_members: { i: STAFF, u: STAFF, d: STAFF },
  person_roles: { i: STAFF, d: STAFF },
  sessions: { i: STAFF, u: STAFF, d: NONE },
  classes: { i: STAFF, u: [...STAFF, 'instructor'] },
  class_days: { i: STAFF, u: [...STAFF, 'instructor'] },
  class_day_instructors: { i: STAFF },
  class_instructor_windows: { i: STAFF },
  class_day_attendance: { i: [...STAFF, 'instructor'] },
  enrolments: { i: STAFF, u: STAFF },
  memberships: { i: STAFF, u: STAFF },
  registrations: { i: STAFF, u: STAFF },
  registration_classes: { i: STAFF, u: STAFF },
  registration_sessions: { i: STAFF },
  registration_files: { i: STAFF },
  session_purchases: { i: STAFF, u: STAFF },
  seat_holds: { i: STAFF, u: STAFF },
  registration_forms: { i: ADMINS, u: ADMINS },
  registration_form_versions: { i: ADMINS },
  registration_form_sessions: { i: ADMINS },
  registration_form_files: { i: ADMINS, d: ADMINS },
  groups: { i: STAFF, u: STAFF, d: STAFF },
  rooms: { i: STAFF, u: STAFF, d: STAFF },
  assignments: { i: STAFF, u: STAFF },
  // A volunteer's check-out is held by its own rules (volunteer-check-in.pg.test.ts).
  check_ins: { i: [...STAFF, 'volunteer'] },
  credentials: { i: ADMINS },
  waiver_versions: { i: ADMINS },
  camp_messages: { i: ADMINS },
  projects: { i: ADMINS },
};

/** Answers, documents and payments: who reads them. A guardian reads its own child's where it already could. */
const SENSITIVE: [string, Who[]][] = [
  ['registrations', [...STAFF, 'parent']],
  ['registration_classes', [...STAFF, 'parent']],
  ['registration_files', [...STAFF, 'parent']],
  ['registration_sessions', STAFF],
  ['session_purchases', STAFF],
];

describe.skipIf(!url)('role write and read rules', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let otherCamp = '';
  const users = {} as Record<Who, string>;
  /** One seeded row per table, as stored. */
  const rows: Record<string, Record<string, unknown>> = {};
  let childId = '';

  const one = async <T = string>(sql: string, params: unknown[]): Promise<T> =>
    (await pool.query<{ v: T }>(sql, params)).rows[0].v;

  async function seed(table: string, values: Record<string, unknown>): Promise<string> {
    const keys = Object.keys(values);
    const { rows: made } = await pool.query<{ v: Record<string, unknown> }>(
      `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING to_jsonb(${table}.*) AS v`,
      Object.values(values),
    );
    rows[table] = made[0].v;

    return made[0].v.id as string;
  }

  /** Runs one statement as the request role for this person, then rolls back. The row count, or the error's code. */
  async function attempt(userId: string, sql: string, params: unknown[] = []): Promise<number | string> {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(
        `SELECT set_config('role', 'buxa_app', true), set_config('app.user_id', $1, true), set_config('app.org_id', $2, true)`,
        [userId, camp],
      );

      return (await db.query(sql, params)).rowCount ?? 0;
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    } finally {
      await db.query('ROLLBACK');
      db.release();
    }
  }

  /** A copy of the seeded row under a new id. Row-level security answers before any constraint does. */
  async function mayInsert(table: string, who: Who): Promise<boolean> {
    const row: Record<string, unknown> = { ...rows[table] };
    if ('id' in row) row.id = randomUUID();
    for (const column of ['recorded_by', 'checked_in_by', 'author_user_id', 'issued_by']) {
      if (column in row) row[column] = users[who];
    }
    const columns = (
      await pool.query<{ c: string }>(
        `SELECT column_name AS c FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND identity_generation IS NULL`,
        [table],
      )
    ).rows.map(r => r.c);
    const list = columns.join(', ');
    const result = await attempt(
      users[who],
      `INSERT INTO ${table} (${list}) SELECT ${list} FROM jsonb_populate_record(NULL::${table}, $1::jsonb)`,
      [JSON.stringify(row)],
    );

    return result !== '42501';
  }

  /** The seeded row only, by the columns that identify it. */
  function target(table: string): { where: string; params: unknown[] } {
    const row = rows[table];
    const keys = 'id' in row ? ['id'] : Object.keys(row).filter(k => k.endsWith('_id') || k === 'role');
    const present = keys.filter(k => row[k] !== null);

    return {
      where: present.map((k, i) => `${k} = $${i + 1}`).join(' AND '),
      params: present.map(k => row[k]),
    };
  }

  async function mayUpdate(table: string, who: Who): Promise<boolean> {
    const column = await one(
      `SELECT column_name AS v FROM information_schema.column_privileges
        WHERE grantee = 'buxa_app' AND table_name = $1 AND privilege_type = 'UPDATE'
        ORDER BY (column_name IN ('name', 'relationship', 'title')) DESC, column_name LIMIT 1`,
      [table],
    );
    const { where, params } = target(table);
    const result = await attempt(users[who], `UPDATE ${table} SET ${column} = ${column} WHERE ${where}`, params);

    return result !== 0 && result !== '42501';
  }

  async function mayDelete(table: string, who: Who): Promise<boolean> {
    const { where, params } = target(table);
    const result = await attempt(users[who], `DELETE FROM ${table} WHERE ${where}`, params);

    return result !== 0 && result !== '42501';
  }

  beforeAll(async () => {
    await migrate(pool);
    const org = (name: string) =>
      one(`INSERT INTO orgs (name, slug, timezone) VALUES ($1, $2, 'UTC') RETURNING id AS v`, [name, `${name}-${tag}`]);
    camp = await org('rules');
    otherCamp = await org('other');
    for (const who of ROLES) {
      users[who] = await one(`INSERT INTO users (email, name, phone) VALUES ($1, $2, '555-0100') RETURNING id AS v`, [
        `${who}-${tag}@rules.test`,
        who,
      ]);
      if (who === 'parent') continue;
      const access = who === 'owner' || who === 'admin' || who === 'staff' ? who : 'viewer';
      await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
        camp,
        users[who],
        access,
      ]);
    }
    const person = async (name: string, born: string, role: string, userId: string | null = null): Promise<string> => {
      const id = await seed('people', {
        org_id: camp,
        given_name: name,
        family_name: 'Test',
        date_of_birth: born,
        phone: '555-0100',
        user_id: userId,
      });
      await seed('person_roles', { org_id: camp, person_id: id, role });

      return id;
    };
    const instructorPerson = await person('Ines', '1985-01-01', 'instructor', users.instructor);
    await person('Vic', '1990-01-01', 'participant', users.volunteer);
    await person('Min', `${new Date().getUTCFullYear() - 15}-01-01`, 'participant', users.minor);
    const guardian = await person('Gail', '1980-01-01', 'guardian');
    childId = await person('Cleo', '2017-01-01', 'camper');
    const household = await seed('households', { org_id: camp, name: 'Home' });
    await seed('household_members', {
      org_id: camp,
      household_id: household,
      person_id: guardian,
      relationship: 'parent',
      is_guardian: true,
    });
    await seed('household_members', {
      org_id: camp,
      household_id: household,
      person_id: childId,
      relationship: 'child',
    });
    await pool.query('INSERT INTO guardian_logins (org_id, person_id, user_id) VALUES ($1, $2, $3)', [
      camp,
      guardian,
      users.parent,
    ]);

    const session = await seed('sessions', { org_id: camp, name: 'Summer' });
    const today = new Date().toISOString().slice(0, 10);
    const series = await seed('classes', {
      org_id: camp,
      session_id: session,
      name: 'Art',
      capacity: 10,
      location: 'Hall',
      weekdays: [1],
      series_starts_at: `${today}T09:00:00Z`,
      series_ends_at: `${today}T10:00:00Z`,
    });
    const day = await seed('class_days', {
      org_id: camp,
      session_id: session,
      class_id: series,
      name: 'Art',
      capacity: 10,
      location: 'Hall',
      starts_at: `${today}T09:00:00Z`,
      ends_at: `${today}T10:00:00Z`,
    });
    await seed('class_day_instructors', { org_id: camp, class_day_id: day, person_id: instructorPerson });
    await seed('class_instructor_windows', { org_id: camp, class_id: series, person_id: instructorPerson });
    const enrolment = await seed('enrolments', {
      org_id: camp,
      class_day_id: day,
      class_id: series,
      person_id: childId,
      status: 'enrolled',
    });
    await seed('class_day_attendance', { org_id: camp, class_day_id: day, person_id: childId, status: 'present' });
    await seed('memberships', {
      org_id: camp,
      person_id: childId,
      plan: 'Summer',
      starts_on: today,
      ends_on: today,
    });
    const form = await seed('registration_forms', { org_id: camp, name: 'Form', draft_name: 'Form' });
    await seed('registration_form_versions', { org_id: camp, form_id: form, version: 1, fields: '[]' });
    await seed('registration_form_sessions', { org_id: camp, form_id: form, session_id: session });
    // The database checks that a handout starts like its type and that a family document is sealed (migration 0013).
    const file = { name: 'a.pdf', content_type: 'application/pdf', size_bytes: 5, bytes: Buffer.from('%PDF-') };
    const sealed = Buffer.concat([Buffer.from('BXE1'), Buffer.alloc(file.size_bytes + 93 - 4)]);
    await seed('registration_form_files', { org_id: camp, form_id: form, ...file });
    const registration = await seed('registrations', {
      org_id: camp,
      form_id: form,
      form_version: 1,
      answers: '{}',
    });
    await seed('registration_classes', {
      org_id: camp,
      registration_id: registration,
      class_day_id: day,
      class_id: series,
      person_id: childId,
      enrolment_id: enrolment,
    });
    await seed('registration_sessions', { org_id: camp, registration_id: registration, session_id: session });
    await seed('registration_files', {
      org_id: camp,
      registration_id: registration,
      field_key: 'form',
      ...file,
      bytes: sealed,
    });
    await seed('session_purchases', {
      org_id: camp,
      session_id: session,
      person_id: childId,
      registration_id: registration,
    });
    await seed('seat_holds', {
      org_id: camp,
      class_day_id: day,
      class_id: series,
      household_id: household,
      person_id: childId,
      expires_at: new Date(Date.now() + 3_600_000),
    });
    const group = await seed('groups', { org_id: camp, session_id: session, name: 'Red', capacity: 5 });
    await seed('rooms', { org_id: camp, session_id: session, name: 'R1', location: 'Hall', capacity: 5 });
    await seed('assignments', {
      org_id: camp,
      session_id: session,
      person_id: childId,
      role: 'camper',
      group_id: group,
      room_id: rows.rooms.id,
    });
    await seed('check_ins', { org_id: camp, person_id: childId, checked_in_at: new Date(), method: 'manual' });
    await seed('credentials', { org_id: camp, person_id: childId, token_hash: randomBytes(32) });
    await seed('waiver_versions', { org_id: camp, title: 'W', body: 'B', version: 1 });
    await seed('camp_messages', {
      org_id: camp,
      title: 'T',
      body: 'B',
      audience_kind: 'role',
      audience_value: 'guardian',
    });
    await seed('projects', { org_id: camp, name: 'Board' });
  });

  afterAll(async () => {
    // Signed records and the audit log refuse some deletes; a leftover camp is unique to this run.
    await pool.query('DELETE FROM orgs WHERE id = ANY($1)', [[camp, otherCamp]]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [Object.values(users)]).catch(() => {});
    await pool.end();
  });

  it.each(Object.entries(WRITES))('%s: each command for each role', async (table, rules) => {
    const got: Record<string, Who[]> = {};
    for (const [command, may] of [
      ['i', mayInsert],
      ['u', mayUpdate],
      ['d', mayDelete],
    ] as const) {
      if (rules[command] === undefined) continue;
      got[command] = [];
      for (const who of ROLES) {
        // A table with no grant for the command refuses before any row rule.
        const granted = await one<boolean>(`SELECT has_any_column_privilege('buxa_app', $1, $2) AS v`, [
          table,
          command === 'i' ? 'INSERT' : 'UPDATE',
        ]);
        if ((command === 'u' && !granted) || !(await may(table, who))) continue;
        got[command].push(who);
      }
    }
    expect(got).toEqual(rules);
  });

  it.each(SENSITIVE)('%s: read by staff and above, and at most the guardian besides', async (table, expected) => {
    const readers: Who[] = [];
    for (const who of ROLES) {
      if ((await attempt(users[who], `SELECT 1 FROM ${table}`)) === 1) readers.push(who);
    }
    expect(readers).toEqual(expected);
  });

  it('a volunteer under 18 reads no other person, and no family', async () => {
    const see = (who: Who, table: string) => attempt(users[who], `SELECT 1 FROM ${table}`);
    expect(await see('minor', 'people')).toBe(1);
    for (const table of ['household_members', 'households', 'memberships', 'enrolments', 'check_ins', 'assignments']) {
      expect(await see('minor', table), table).toBe(0);
    }
    expect(await see('volunteer', 'household_members')).toBe(2);
  });

  it('an archived camp takes no write from any role', async () => {
    await pool.query('UPDATE orgs SET archived_at = now() WHERE id = $1', [camp]);
    try {
      for (const [table, rules] of Object.entries(WRITES)) {
        // Closing an open visit or an expired hold stays possible for the scheduled jobs.
        if (rules.i) expect(await mayInsert(table, 'owner'), `insert ${table}`).toBe(false);
        if (rules.u?.length && table !== 'check_ins' && table !== 'seat_holds') {
          expect(await mayUpdate(table, 'owner'), `update ${table}`).toBe(false);
        }
      }
    } finally {
      await pool.query('UPDATE orgs SET archived_at = NULL WHERE id = $1', [camp]);
    }
  });

  it('a guardian who is a member changes only the emergency contact of its child', async () => {
    const guardianEmail = `viewer-${tag}@rules.test`;
    await pool.query(`UPDATE people SET email = $2 WHERE org_id = $1 AND given_name = 'Gail'`, [camp, guardianEmail]);
    const set = (column: string, value: string) =>
      attempt(users.viewer, `UPDATE people SET ${column} = $2 WHERE id = $1`, [childId, value]);
    expect(
      await attempt(
        users.viewer,
        `UPDATE people SET emergency_contact_name = 'Em', emergency_contact_phone = '5550100100' WHERE id = $1`,
        [childId],
      ),
    ).toBe(1);
    expect(await set('phone', '555-0199')).toBe('42501');
    expect(await set('date_of_birth', '2016-01-01')).toBe('42501');
    await pool.query(`UPDATE people SET email = NULL WHERE org_id = $1 AND given_name = 'Gail'`, [camp]);
    expect(await set('phone', '555-0199')).toBe(0);
  });

  it('an instructor renames its own class and changes nothing else on it', async () => {
    const day = rows.class_days.id;
    const set = (sql: string) => attempt(users.instructor, `UPDATE class_days SET ${sql} WHERE id = $1`, [day]);
    expect(await set(`name = 'Painting'`)).toBe(1);
    expect(await set(`capacity = 99`)).toBe('42501');
  });

  it('only an admin or the owner authorises pickup', async () => {
    const authorise = (who: Who) =>
      attempt(users[who], 'UPDATE household_members SET can_pickup = true WHERE person_id <> $1', [childId]);
    expect(await authorise('staff')).toBe('42501');
    expect(await authorise('admin')).toBe(1);
  });

  it('an audit row names its own writer and time', async () => {
    const write = (who: Who, actor: string | null) =>
      attempt(
        users[who],
        `INSERT INTO audit_log (org_id, actor_id, action, entity, at) VALUES ($1, $2, 'org.delete', 'org', '2020-01-01')`,
        [camp, actor],
      );
    expect(await write('viewer', users.owner)).toBe('42501');
    expect(await write('volunteer', null)).toBe('42501');
    expect(await write('viewer', users.viewer)).toBe(1);
    expect(await write('staff', null)).toBe(1);
    expect(
      await attempt(
        users.admin,
        `WITH made AS (INSERT INTO audit_log (org_id, actor_id, action, entity, at)
           VALUES ($1, $2, 'x.y', 'org', '2020-01-01') RETURNING at)
         SELECT 1 FROM made WHERE at > now() - interval '1 minute'`,
        [camp, users.admin],
      ),
    ).toBe(1);
  });

  it('a notification for another person comes from staff, or from an instructor about a class', async () => {
    const send = (who: Who, kind: string) =>
      attempt(
        users[who],
        `INSERT INTO notifications (org_id, user_id, kind, title, link) VALUES ($1, $2, $3, 'T', '/camp/x')`,
        [camp, users.owner, kind],
      );
    for (const who of ['viewer', 'volunteer', 'minor', 'parent'] as const) {
      expect(await send(who, 'schedule'), who).toBe('42501');
    }
    expect(await send('instructor', 'people')).toBe('42501');
    expect(await send('instructor', 'schedule')).toBe(1);
    expect(await send('staff', 'people')).toBe(1);
  });

  it('a login shows no phone or sign-in id, and its email only to itself and admins', async () => {
    expect(await attempt(users.volunteer, 'SELECT phone FROM users')).toBe('42501');
    expect(await attempt(users.owner, 'SELECT auth_id FROM users')).toBe('42501');
    expect(await attempt(users.owner, 'SELECT email FROM users')).toBe('42501');
    const email = (who: Who, of: Who) =>
      attempt(users[who], 'SELECT 1 WHERE buxa_member_email($1) IS NOT NULL', [users[of]]);
    expect(await email('volunteer', 'owner')).toBe(0);
    expect(await email('staff', 'owner')).toBe(0);
    expect(await email('volunteer', 'volunteer')).toBe(1);
    expect(await email('admin', 'volunteer')).toBe(1);
  });

  it('a badge hash is matched, not listed', async () => {
    expect(await attempt(users.owner, 'SELECT token_hash FROM credentials')).toBe('42501');
    const holder = (who: Who) =>
      attempt(users[who], 'SELECT 1 WHERE buxa_badge_holder($1) = $2', [
        Buffer.from((rows.credentials.token_hash as string).slice(2), 'hex'),
        childId,
      ]);
    for (const who of ['staff', 'viewer', 'instructor', 'volunteer'] as const) expect(await holder(who), who).toBe(1);
    for (const who of ['minor', 'parent'] as const) expect(await holder(who), who).toBe(0);
  });

  it('a purchase and a board history entry point only at rows of their own camp', async () => {
    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Other') RETURNING id AS v`, [
      otherCamp,
    ]);
    await expect(
      pool.query(
        `INSERT INTO session_purchases (org_id, session_id, person_id, registration_id) VALUES ($1, $2, $3, $4)`,
        [otherCamp, session, childId, rows.registrations.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    const refs = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conname IN ('session_purchases_registration_fkey', 'project_activity_task_fkey')`,
    );
    expect(refs.rows).toHaveLength(2);
    for (const { def } of refs.rows) expect(def).toMatch(/FOREIGN KEY \(org_id, /);
  });
});
