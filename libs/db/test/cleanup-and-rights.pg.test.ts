import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, withOrg } from '../src';
import { memberOf } from './support';

// Migration 0006: the cleanup of old codes and seat holds, and the two delete rights taken away.

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('migration 0006', () => {
  const pool = new pg.Pool({ connectionString: url });
  let camp: string;
  let user: string;

  const one = async (sql: string, params: unknown[]): Promise<string> =>
    (await pool.query<{ id: string }>(sql, params)).rows[0].id;

  beforeAll(async () => {
    await migrate(pool);
    camp = await one(`INSERT INTO orgs (name, slug) VALUES ('Old', $1) RETURNING id`, [
      `old-${randomBytes(6).toString('hex')}`,
    ]);
    user = await memberOf(pool, camp);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [camp]);
    await pool.query('DELETE FROM users WHERE id = $1', [user]);
    await pool.end();
  });

  it('deletes codes and holds older than 30 days, and keeps recent ones and those a registration points to', async () => {
    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'S') RETURNING id`, [camp]);
    const day = await one(
      `INSERT INTO class_days (org_id, session_id, starts_at, ends_at, location, capacity)
       VALUES ($1, $2, now(), now() + interval '1 hour', 'Hall', 20) RETURNING id`,
      [camp, session],
    );
    const household = await one(`INSERT INTO households (org_id, name) VALUES ($1, 'H') RETURNING id`, [camp]);
    const hold = async (expired: string, released: string | null = null): Promise<string> => {
      const person = await one(
        `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES ($1, 'A', 'B', '2016-01-01', '+1 555 0100') RETURNING id`,
        [camp],
      );

      return one(
        `INSERT INTO seat_holds (org_id, class_day_id, household_id, person_id, expires_at, released_at, release_reason)
         VALUES ($1, $2, $3, $4, now() - $5::interval, now() - $6::interval,
                 CASE WHEN $6::interval IS NULL THEN NULL ELSE 'cancelled' END) RETURNING id`,
        [camp, day, household, person, expired, released],
      );
    };
    const oldExpired = await hold('31 days');
    const oldReleased = await hold('40 days', '31 days');
    const recentExpired = await hold('29 days');
    const recentlyReleased = await hold('40 days', '1 day');
    const registered = await hold('60 days', '60 days');
    const form = await one(
      `INSERT INTO registration_forms (org_id, name, draft_name) VALUES ($1, 'F', 'F') RETURNING id`,
      [camp],
    );
    await pool.query(
      `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES ($1, $2, 1, '[]')`,
      [camp, form],
    );
    const registration = await one(
      `INSERT INTO registrations (org_id, form_id, form_version, answers, status)
       VALUES ($1, $2, 1, '{"standard":{},"custom":{}}', 'pending') RETURNING id`,
      [camp, form],
    );
    const place = await one(
      `INSERT INTO registration_classes (org_id, registration_id, class_day_id, person_id, hold_id, class_id)
       SELECT h.org_id, $2, h.class_day_id, h.person_id, h.id, h.class_id FROM seat_holds h WHERE h.id = $1 RETURNING id`,
      [registered, registration],
    );
    const code = async (expired: number): Promise<string> =>
      one(
        `INSERT INTO gate_verification_codes (org_id, household_id, purpose, code_hash, created_at, expires_at)
         VALUES ($1, $2, 'gate', $3, now() - make_interval(days => $4 + 1), now() - make_interval(days => $4)) RETURNING id`,
        [camp, household, randomBytes(32), expired],
      );
    await code(31);
    const recentCode = await code(29);

    await pool.query('SELECT buxa_delete_expired_codes_and_holds()');

    const ids = async (table: string): Promise<string[]> =>
      (await pool.query<{ id: string }>(`SELECT id FROM ${table} WHERE org_id = $1`, [camp])).rows.map(r => r.id);
    expect((await ids('seat_holds')).sort()).toEqual([recentExpired, recentlyReleased, registered].sort());
    expect(await ids('seat_holds')).not.toContain(oldExpired);
    expect(await ids('seat_holds')).not.toContain(oldReleased);
    expect(await ids('registration_classes')).toEqual([place]);
    expect(await ids('gate_verification_codes')).toEqual([recentCode]);
  });

  it('is not the app role’s to run', async () => {
    await expect(
      withOrg(pool, user, camp, db => db.query('SELECT buxa_delete_expired_codes_and_holds()')),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it.each(['session_reminders', 'reminder_sends'])('buxa_app cannot delete from %s', async table => {
    await expect(withOrg(pool, user, camp, db => db.query(`DELETE FROM ${table}`))).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('still lets a session take its reminders with it', async () => {
    const session = await one(`INSERT INTO sessions (org_id, name) VALUES ($1, 'Gone') RETURNING id`, [camp]);
    await pool.query(`INSERT INTO session_reminders (org_id, session_id, body, send_at) VALUES ($1, $2, 'Hi', now())`, [
      camp,
      session,
    ]);

    await pool.query('DELETE FROM sessions WHERE id = $1', [session]);

    const left = await pool.query('SELECT 1 FROM session_reminders WHERE session_id = $1', [session]);
    expect(left.rowCount).toBe(0);
  });
});
