import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Migration 0015 asks for the caller's membership once per query. Who sees which rows must not change.
const url = process.env.DATABASE_URL;

const TABLES = ['people', 'person_roles', 'memberships', 'check_ins'] as const;

describe.skipIf(!url)('membership checked once per query (migration 0015)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomUUID().slice(0, 8);
  const camps: string[] = [];
  const users: string[] = [];

  const makeUser = async (label: string) => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users(email, name) VALUES ($1, 'Test') RETURNING id`,
      [`${label}-${tag}@once.test`],
    );
    users.push(rows[0].id);

    return rows[0].id;
  };

  /** A camp with its owner and one row in each of the four tables. */
  const makeCamp = async (label: string) => {
    const owner = await makeUser(`owner-${label}`);
    const org = (
      await pool.query<{ id: string }>(`INSERT INTO orgs(name, slug) VALUES ('Once Camp', $1) RETURNING id`, [
        `once-${label}-${tag}`,
      ])
    ).rows[0].id;
    camps.push(org);
    await pool.query(`INSERT INTO org_members(org_id, user_id, role) VALUES ($1, $2, 'owner')`, [org, owner]);
    const person = (
      await pool.query<{ id: string }>(
        `INSERT INTO people(org_id, given_name, family_name, phone, date_of_birth) VALUES ($1, 'Sam', 'Vale', '0400 000 000', '2016-01-01') RETURNING id`,
        [org],
      )
    ).rows[0].id;
    await pool.query(`INSERT INTO person_roles(org_id, person_id, role) VALUES ($1, $2, 'camper')`, [org, person]);
    await pool.query(
      `INSERT INTO memberships(org_id, person_id, plan, starts_on, ends_on) VALUES ($1, $2, 'Season', '2027-01-01', '2027-12-31')`,
      [org, person],
    );
    await pool.query(
      `INSERT INTO check_ins(org_id, person_id, checked_in_at, method) VALUES ($1, $2, now(), 'manual')`,
      [org, person],
    );

    return { org, owner };
  };

  /** Rows of one camp that the user reads while that camp, or `selected`, is the current one. */
  const seen = (userId: string, table: string, camp: string, selected = camp) =>
    withOrg(pool, userId, selected, async db => {
      const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`, [
        camp,
      ]);

      return rows[0].n;
    });

  let a: { org: string; owner: string };
  let b: { org: string; owner: string };

  beforeAll(async () => {
    await migrate(pool);
    a = await makeCamp('a');
    b = await makeCamp('b');
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = ANY($1)', [camps]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]).catch(() => {});
    await pool.end();
  });

  it.each(TABLES)('%s: only a current member of the current camp reads its rows', async table => {
    expect(await seen(a.owner, table, a.org)).toBe(1);
    expect(await seen(b.owner, table, a.org)).toBe(0);
    expect(await seen(a.owner, table, b.org, a.org)).toBe(0);

    const expired = await makeUser(`expired-${table}`);
    await pool.query(
      `INSERT INTO org_members(org_id, user_id, role, expires_at) VALUES ($1, $2, 'staff', now() - interval '1 day')`,
      [a.org, expired],
    );
    expect(await seen(expired, table, a.org)).toBe(0);
  });

  // Migrations 0015 and 0016. A rule written the old way would still pass every access test, only slowly.
  it('no rule on a table read in bulk checks membership once per row', async () => {
    const tables = [
      ...TABLES,
      'meeting_participants',
      'household_members',
      'enrolments',
      'class_meetings',
      'classes',
      'org_members',
      'households',
      'sessions',
      'session_instructors',
      'registration_forms',
      'registration_form_versions',
      'registrations',
      'registration_form_sessions',
      'seat_holds',
    ];
    const { rows } = await pool.query<{ policy: string }>(
      `SELECT tablename || '.' || policyname AS policy FROM pg_policies
        WHERE schemaname = 'public' AND tablename = ANY($1) AND qual LIKE '%is_member(org_id)%'`,
      [tables],
    );
    expect(rows).toEqual([]);
  });

  it('a non-member cannot add a person to the camp', async () => {
    await expect(
      withOrg(pool, b.owner, a.org, db =>
        db.query(
          `INSERT INTO people(org_id, given_name, family_name, phone) VALUES ($1, 'No', 'Entry', '0400 000 000')`,
          [a.org],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
