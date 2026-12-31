import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Project visibility (migration 0013). An owner sees every project in the camp, as an admin does, even one they are not a member of.
 * A staff member who is not a member of a project does not see it. These run as the app role through withOrg, so row-level security
 * decides.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('project visibility: owners see every project (migration 0013)', () => {
  const pool = new pg.Pool({ connectionString: url });
  let orgId = '';
  let owner = '';
  let staff = '';
  let boardId = '';

  beforeAll(async () => {
    await migrate(pool);
    const tag = randomBytes(6).toString('hex');
    orgId = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Visibility test', $1, 'Australia/Sydney') RETURNING id`,
        [`visibility-${tag}`],
      )
    ).rows[0].id;
    [owner, staff] = (
      await pool.query<{ id: string }>(
        `INSERT INTO users (email, name) SELECT 'visibility-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 2) n RETURNING id`,
        [tag],
      )
    ).rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff')`, [
      orgId,
      owner,
      staff,
    ]);
    // A project only the staff member is on. The owner is not a member.
    boardId = randomUUID();
    await pool.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Staff project', $3)`, [
      boardId,
      orgId,
      staff,
    ]);
    await pool.query(
      `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
      [orgId, boardId, staff],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [orgId]);
    await pool.end();
  });

  const visibleTo = (userId: string) =>
    withOrg(pool, userId, orgId, async db => {
      const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM projects WHERE id = $1', [
        boardId,
      ]);

      return rows[0].n;
    });

  it('lets an owner who is not a member see the project', async () => {
    expect(await visibleTo(owner)).toBe(1);
  });

  it('keeps the project hidden from a staff member who is not on it', async () => {
    const other = (
      await pool.query<{ id: string }>(
        `INSERT INTO users (email, name) VALUES ('visibility-other-' || $1 || '@example.test', 'other') RETURNING id`,
        [orgId],
      )
    ).rows[0].id;
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'staff')`, [orgId, other]);
    expect(await visibleTo(other)).toBe(0);
  });
});
