import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Migration 0008 (#608): the database holds a volunteer to check-in and check-out. Runs as the request role. Needs DATABASE_URL.
const url = process.env.DATABASE_URL;
const DENIED = /permission denied|row-level security|only check a visit out/;

describe.skipIf(!url)('volunteer check-in (row-level security)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let owner = '';
  let adult = '';
  let child = '';
  let camper = '';

  const run = async (userId: string, sql: string, params: unknown[] = []): Promise<number | 'denied'> => {
    try {
      return (await withOrg(pool, userId, camp, db => db.query(sql, params))).rowCount ?? 0;
    } catch (error) {
      if (error instanceof Error && DENIED.test(error.message)) {
        return 'denied';
      }
      throw error;
    }
  };
  const user = async (name: string, role: string): Promise<string> => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`,
      [`${name}-${tag}@t.test`],
    );
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [camp, rows[0].id, role]);

    return rows[0].id;
  };
  const person = async (role: string, born: string, userId: string | null = null): Promise<string> => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone)
       VALUES ($1, 'Test', $2, $3, $4, '555-0100') RETURNING id`,
      [camp, role, userId, born],
    );
    await pool.query('INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, $3)', [
      camp,
      rows[0].id,
      role,
    ]);

    return rows[0].id;
  };
  const kindOf = async (userId: string): Promise<string | null> =>
    (
      await withOrg(pool, userId, camp, db =>
        db.query<{ kind: string | null }>('SELECT buxa_volunteer_kind($1) AS kind', [camp]),
      )
    ).rows[0].kind;
  const CHECK_IN = `INSERT INTO check_ins (org_id, person_id, checked_in_at, checked_in_by, method, override_reason)
                    VALUES ($1, $2, now(), $3, 'manual', $4)`;

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Vol', $1, 'UTC') RETURNING id`,
        [`vol-${tag}`],
      )
    ).rows[0].id;
    owner = await user('owner', 'owner');
    adult = await user('adult', 'viewer');
    child = await user('child', 'viewer');
    await person('participant', '1990-01-01', adult);
    await person('participant', `${new Date().getUTCFullYear() - 15}-01-01`, child);
    camper = await person('camper', '2018-01-01');
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [camp]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [[owner, adult, child]]).catch(() => {});
    await pool.end();
  });

  it('names who is a volunteer and who may check in', async () => {
    expect(await kindOf(adult)).toBe('check_in');
    expect(await kindOf(child)).toBe('no_check_in');
    expect(await kindOf(owner)).toBeNull();
  });

  it('writes no record a check-in only reads, its own role included', async () => {
    expect(await run(adult, `UPDATE people SET phone = '1' WHERE org_id = $1`, [camp])).toBe(0);
    expect(await run(adult, 'DELETE FROM person_roles WHERE org_id = $1', [camp])).toBe(0);
    expect(await run(adult, `INSERT INTO households (org_id, name) VALUES ($1, 'New')`, [camp])).toBe('denied');
    expect(await run(adult, 'SELECT 1 FROM registrations')).toBe(0);
  });

  it('checks in and out, with no override and no other change to a visit', async () => {
    expect(await run(child, CHECK_IN, [camp, camper, child, null])).toBe('denied');
    expect(await run(adult, CHECK_IN, [camp, camper, adult, 'because'])).toBe('denied');
    expect(await run(adult, CHECK_IN, [camp, camper, adult, null])).toBe(1);
    const close = `UPDATE check_ins SET checked_out_at = now(), checked_out_by = $1 WHERE checked_out_at IS NULL`;
    expect(await run(adult, `UPDATE check_ins SET checked_in_at = now() - interval '1 day'`)).toBe('denied');
    expect(await run(adult, close, [adult])).toBe(1);
    expect(await run(adult, 'UPDATE check_ins SET note = $1', ['edited'])).toBe(0);
    // The app role has no DELETE on visits at all, so this is refused rather than matching nothing.
    expect(await run(adult, 'DELETE FROM check_ins')).toBe('denied');
  });

  it('reads who is on site and the visits they closed, not the rest of the log', async () => {
    await pool.query(
      `INSERT INTO check_ins (org_id, person_id, checked_in_by, method, checked_in_at, checked_out_at, checked_out_by)
       VALUES ($1, $2, $3, 'manual', now() - interval '2 days', now() - interval '1 day', $3)`,
      [camp, camper, owner],
    );
    expect(await run(adult, 'SELECT 1 FROM check_ins')).toBe(1);
    expect(await run(owner, 'SELECT 1 FROM check_ins')).toBe(2);
  });
});
