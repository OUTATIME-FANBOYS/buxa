import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '../src';

const url = process.env.DATABASE_URL;

// Migration 0038: buxa_ended_memberships_of tells a signed-in person which camps have ended their access, so sign-in can say so.
// It must name only the caller's own ended camps: not live ones, not open-ended ones, and not another person's.
describe.skipIf(!url)('ended memberships (0038)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(6).toString('hex');
  let member = '';
  let other = '';

  beforeAll(async () => {
    await migrate(pool);
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Member'), ($2, 'Other') RETURNING id`,
      [`member-${tag}@ended.test`, `other-${tag}@ended.test`],
    );
    [member, other] = users.rows.map(r => r.id);
    const camps = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug) VALUES ($1, $2), ($3, $4), ($5, $6) RETURNING id`,
      [`Ended ${tag}`, `ended-${tag}`, `Live ${tag}`, `live-${tag}`, `Open ${tag}`, `open-${tag}`],
    );
    const [ended, live, open] = camps.rows.map(r => r.id);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role, expires_at) VALUES
         ($1, $4, 'viewer', now() - interval '1 day'),
         ($2, $4, 'viewer', now() + interval '30 days'),
         ($3, $4, 'viewer', NULL),
         ($1, $5, 'viewer', NULL)`,
      [ended, live, open, member, other],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  const endedFor = (userId: string) =>
    withOrg(pool, userId, null, db =>
      db.query<{ org_name: string }>('SELECT org_name FROM buxa_ended_memberships_of()'),
    );

  it('names the camp whose access ended, and not a live or open-ended one', async () => {
    expect((await endedFor(member)).rows.map(r => r.org_name)).toEqual([`Ended ${tag}`]);
  });

  it('names nothing for a person whose access in that camp has not ended', async () => {
    expect((await endedFor(other)).rows).toEqual([]);
  });
});
