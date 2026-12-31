import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migrate, withOrg } from '../src';

// Membership rules that hold however a row is changed (migration 0015).
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('member safeguards (migration 0015)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(4).toString('hex');
  const users: Record<'owner' | 'temp' | 'admin' | 'admin2' | 'joiner', string> = {
    owner: '',
    temp: '',
    admin: '',
    admin2: '',
    joiner: '',
  };
  let org = '';

  const email = (label: string) => `${label}-${tag}@safeguards.test`;
  const as = (actor: string, sql: string, values: unknown[]) =>
    withOrg(pool, actor, org, db => db.query(sql, values));
  const setExpiry = (actor: string, target: string, day: string | null) =>
    as(actor, 'SELECT buxa_set_member_expiry($1, $2, $3)', [org, target, day]);
  const count = async (table: string) =>
    (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`, [org])).rows[0].n;

  beforeAll(async () => {
    await migrate(pool);
    org = (
      await pool.query<{ id: string }>(`INSERT INTO orgs(name, slug) VALUES ('Safeguards', $1) RETURNING id`, [
        `safeguards-${tag}`,
      ])
    ).rows[0].id;
    for (const label of Object.keys(users) as (keyof typeof users)[]) {
      users[label] = (
        await pool.query<{ id: string }>(
          `INSERT INTO users(email, name, first_name) VALUES ($1, 'Test', 'Test') RETURNING id`,
          [email(label)],
        )
      ).rows[0].id;
    }
  });

  beforeEach(async () => {
    await pool.query('UPDATE orgs SET archived_at = NULL WHERE id = $1', [org]);
    await pool.query('DELETE FROM member_invites WHERE org_id = $1', [org]);
    await pool.query('DELETE FROM org_members WHERE org_id = $1', [org]);
    await pool.query(
      `INSERT INTO org_members(org_id, user_id, role, expires_at)
       VALUES ($1,$2,'owner',NULL), ($1,$3,'owner','2099-01-01'), ($1,$4,'admin',NULL), ($1,$5,'admin',NULL)`,
      [org, users.owner, users.temp, users.admin, users.admin2],
    );
    await pool.query('DELETE FROM camp_calendar_tokens WHERE org_id = $1', [org]);
    await pool.query('INSERT INTO camp_calendar_tokens(org_id, token_hash) VALUES ($1, $2)', [org, randomBytes(32)]);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [org]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [Object.values(users)]).catch(() => {});
    await pool.end();
  });

  it('keeps one owner whose access does not end, on expiry, role change and removal', async () => {
    const lasting = 'A camp must keep an owner whose access does not end';
    await expect(setExpiry(users.temp, users.owner, '2098-01-01')).rejects.toThrow(lasting);
    await expect(
      as(users.temp, `SELECT buxa_change_member_role($1, $2, 'staff')`, [org, users.owner]),
    ).rejects.toThrow(lasting);
    await expect(as(users.temp, 'SELECT buxa_remove_member($1, $2)', [org, users.owner])).rejects.toThrow(lasting);
  });

  it('lets an owner give an end date to another owner while a lasting one stays', async () => {
    await setExpiry(users.owner, users.temp, '2098-01-01');
  });

  it('lets an admin change the expiry only of people below admin', async () => {
    await expect(setExpiry(users.admin, users.admin2, '2098-01-01')).rejects.toThrow('below your own access');
  });

  it('cancels a removed person’s invites and withdraws the links they could see', async () => {
    await pool.query(
      `INSERT INTO member_invites(org_id, email, name, role, token_hash, created_by)
       VALUES ($1, $2, 'New', 'viewer', $3, $4)`,
      [org, email('joiner'), randomBytes(32), users.admin],
    );
    await as(users.owner, 'SELECT buxa_remove_member($1, $2)', [org, users.admin]);
    expect(await count('member_invites')).toBe(0);
    expect(await count('camp_calendar_tokens')).toBe(0);
  });

  it('refuses accepting an invite into an archived camp', async () => {
    const hash = randomBytes(32);
    await pool.query(
      `INSERT INTO member_invites(org_id, email, name, phone, date_of_birth, role, token_hash, created_by)
       VALUES ($1, $2, 'New', '555-0100-000', '1990-01-01', 'viewer', $3, $4)`,
      [org, email('joiner'), hash, users.owner],
    );
    await pool.query('UPDATE orgs SET archived_at = now() WHERE id = $1', [org]);
    await expect(
      withOrg(pool, users.joiner, null, db => db.query('SELECT * FROM buxa_accept_invite($1)', [hash])),
    ).rejects.toThrow('This invite cannot be used.');
  });
});
