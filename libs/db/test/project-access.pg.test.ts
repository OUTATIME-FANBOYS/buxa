import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Project access levels (migration 0011). A project member with 'edit' writes to the project; one with 'view' reads it and
 * cannot write. The database decides, so these run as the app role through withOrg, with row-level security applied.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('project access: view-only members read but cannot write (migration 0011)', () => {
  const pool = new pg.Pool({ connectionString: url });
  let orgId = '';
  let owner = '';
  let editor = '';
  let viewer = '';
  let boardId = '';
  let columnId = '';

  beforeAll(async () => {
    await migrate(pool);
    const tag = randomBytes(6).toString('hex');
    orgId = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Access test', $1, 'Australia/Sydney') RETURNING id`,
        [`access-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'access-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 3) n RETURNING id`,
      [tag],
    );
    [owner, editor, viewer] = users.rows.map(r => r.id);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff'), ($1, $4, 'staff')`,
      [orgId, owner, editor, viewer],
    );
    // The board is created with its id chosen here: RETURNING would read the new row back, and the creator is not a project member yet.
    boardId = randomUUID();
    await withOrg(pool, owner, orgId, async db => {
      await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Access board', $3)`, [
        boardId,
        orgId,
        owner,
      ]);
      await db.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
        [orgId, boardId, owner],
      );
    });
    columnId = (
      await withOrg(pool, owner, orgId, async db =>
        db.query<{ id: string }>(
          `INSERT INTO project_columns (org_id, project_id, name, kind, position) VALUES ($1, $2, 'To do', 'open', 1) RETURNING id`,
          [orgId, boardId],
        ),
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit'), ($1, $2, $4, 'member', 'view')`,
      [orgId, boardId, editor, viewer],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [orgId]);
    await pool.end();
  });

  const insertTask = (userId: string, title: string) =>
    withOrg(pool, userId, orgId, db =>
      db.query(`INSERT INTO tasks (org_id, project_id, column_id, title, position) VALUES ($1, $2, $3, $4, 1)`, [
        orgId,
        boardId,
        columnId,
        title,
      ]),
    );

  it('a view-only member can read the project', async () => {
    const rows = await withOrg(pool, viewer, orgId, db => db.query(`SELECT id FROM projects WHERE id = $1`, [boardId]));
    expect(rows.rowCount).toBe(1);
  });

  it('a view-only member cannot add a task, and no row is written', async () => {
    await expect(insertTask(viewer, 'Blocked')).rejects.toThrow(/row-level security/);
    const count = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM tasks WHERE project_id = $1 AND title = 'Blocked'`,
      [boardId],
    );
    expect(count.rows[0].n).toBe(0);
  });

  it('an edit member can add a task to the project', async () => {
    await expect(insertTask(editor, 'Allowed')).resolves.toBeDefined();
  });

  it('an admin or owner can switch an editor to view-only, and then their writes are refused', async () => {
    const changed = await withOrg(pool, owner, orgId, db =>
      db.query(`UPDATE project_members SET access = 'view' WHERE project_id = $1 AND person_id = $2`, [
        boardId,
        editor,
      ]),
    );
    expect(changed.rowCount).toBe(1);
    await expect(insertTask(editor, 'After the change')).rejects.toThrow(/row-level security/);
  });

  it("a staff member cannot change anyone's access: no row changes", async () => {
    const changed = await withOrg(pool, viewer, orgId, db =>
      db.query(`UPDATE project_members SET access = 'edit' WHERE project_id = $1 AND person_id = $2`, [
        boardId,
        viewer,
      ]),
    );
    expect(changed.rowCount).toBe(0);
    const row = await pool.query<{ access: string }>(
      `SELECT access FROM project_members WHERE project_id = $1 AND person_id = $2`,
      [boardId, viewer],
    );
    expect(row.rows[0].access).toBe('view');
  });
});
