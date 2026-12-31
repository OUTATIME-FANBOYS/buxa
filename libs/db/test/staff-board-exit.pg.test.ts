import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Phase 5 exit checks, on the database with row-level security applied (the app role, through withOrg):
 *  (a) a viewer cannot create or move a task;
 *  (b) only an admin or an owner can delete a project.
 * The service-level matrix for the same rules is layers/server/src/kanban/KanbanService.test.ts.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('phase 5 exit: viewers cannot write tasks, only admins and owners delete projects', () => {
  const pool = new pg.Pool({ connectionString: url });
  let orgId = '';
  let owner = '';
  let admin = '';
  let staff = '';
  let staffViewOnly = '';
  let viewer = '';
  let boardId = '';
  let columnId = '';
  let taskId = '';

  const asUser = <T>(userId: string, fn: Parameters<typeof withOrg<T>>[3]) => withOrg(pool, userId, orgId, fn);

  beforeAll(async () => {
    await migrate(pool);
    const tag = randomBytes(6).toString('hex');
    orgId = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Exit test', $1, 'Australia/Sydney') RETURNING id`,
        [`exit-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'exit-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 5) n RETURNING id`,
      [tag],
    );
    [owner, admin, staff, staffViewOnly, viewer] = users.rows.map(r => r.id);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'staff'), ($1, $5, 'staff'), ($1, $6, 'viewer')`,
      [orgId, owner, admin, staff, staffViewOnly, viewer],
    );
    boardId = randomUUID();
    await asUser(owner, async db => {
      await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Exit board', $3)`, [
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
      await asUser(owner, db =>
        db.query<{ id: string }>(
          `INSERT INTO project_columns (org_id, project_id, name, kind, position) VALUES ($1, $2, 'To do', 'open', 1) RETURNING id`,
          [orgId, boardId],
        ),
      )
    ).rows[0].id;
    // The camp viewer is put on the project with edit access, to show that the camp role still stops the write.
    await pool.query(
      `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit'), ($1, $2, $4, 'member', 'view'), ($1, $2, $5, 'member', 'edit')`,
      [orgId, boardId, staff, staffViewOnly, viewer],
    );
    taskId = (
      await asUser(owner, db =>
        db.query<{ id: string }>(
          `INSERT INTO tasks (org_id, project_id, column_id, title, position) VALUES ($1, $2, $3, 'Existing', 1) RETURNING id`,
          [orgId, boardId, columnId],
        ),
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [orgId]);
    await pool.end();
  });

  const insertTask = (userId: string, title: string) =>
    asUser(userId, db =>
      db.query(`INSERT INTO tasks (org_id, project_id, column_id, title, position) VALUES ($1, $2, $3, $4, 2)`, [
        orgId,
        boardId,
        columnId,
        title,
      ]),
    );

  // Moves the task to another column. A row the policy hides is not updated and no error is raised, so the count is what matters.
  const moveTask = async (userId: string, toColumn: string) =>
    asUser(userId, db =>
      db.query(`UPDATE tasks SET column_id = $3 WHERE org_id = $1 AND id = $2`, [orgId, taskId, toColumn]),
    );

  describe('(a) a viewer cannot create or move a task', () => {
    it('refuses a viewer’s insert, even on a project the viewer is a member of', async () => {
      await expect(insertTask(viewer, 'Viewer task')).rejects.toThrow(/row-level security/);
    });

    it('leaves the task where it was when a viewer moves it', async () => {
      const otherColumn = (
        await asUser(owner, db =>
          db.query<{ id: string }>(
            `INSERT INTO project_columns (org_id, project_id, name, kind, position) VALUES ($1, $2, 'Done', 'done', 2) RETURNING id`,
            [orgId, boardId],
          ),
        )
      ).rows[0].id;
      const moved = await moveTask(viewer, otherColumn);
      expect(moved.rowCount).toBe(0);
      const row = await pool.query<{ column_id: string }>(`SELECT column_id FROM tasks WHERE id = $1`, [taskId]);
      expect(row.rows[0].column_id).toBe(columnId);
    });

    it('lets a staff member with edit access insert and move, as the control for the two refusals above', async () => {
      await expect(insertTask(staff, 'Staff task')).resolves.toBeDefined();
      const otherColumn = (
        await pool.query<{ id: string }>(`SELECT id FROM project_columns WHERE project_id = $1 AND name = 'Done'`, [
          boardId,
        ])
      ).rows[0].id;
      const moved = await moveTask(staff, otherColumn);
      expect(moved.rowCount).toBe(1);
    });

    it('refuses a staff member whose access to the project is view-only', async () => {
      await expect(insertTask(staffViewOnly, 'View-only task')).rejects.toThrow(/row-level security/);
      const moved = await moveTask(staffViewOnly, columnId);
      expect(moved.rowCount).toBe(0);
    });
  });

  describe('(b) only an admin or an owner can delete a project', () => {
    const deleteBoard = (userId: string, id: string) =>
      asUser(userId, db => db.query(`DELETE FROM projects WHERE org_id = $1 AND id = $2`, [orgId, id]));

    /** A fresh project per attempt, so a refused delete does not leave the next attempt with nothing to delete. */
    async function freshBoard(): Promise<string> {
      const id = randomUUID();
      await asUser(owner, async db => {
        await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Delete me', $3)`, [
          id,
          orgId,
          owner,
        ]);
        await db.query(
          `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
          [orgId, id, owner],
        );
      });

      return id;
    }

    const exists = async (id: string) =>
      (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM projects WHERE id = $1`, [id])).rows[0].n === 1;

    it('refuses a staff member on the project with edit access', async () => {
      const id = await freshBoard();
      await pool.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit')`,
        [orgId, id, staff],
      );
      const deleted = await deleteBoard(staff, id);
      expect(deleted.rowCount).toBe(0);
      expect(await exists(id)).toBe(true);
    });

    it('refuses a viewer, even one on the project', async () => {
      const id = await freshBoard();
      await pool.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit')`,
        [orgId, id, viewer],
      );
      const deleted = await deleteBoard(viewer, id);
      expect(deleted.rowCount).toBe(0);
      expect(await exists(id)).toBe(true);
    });

    it('lets an admin delete a project they are not on', async () => {
      const id = await freshBoard();
      const deleted = await deleteBoard(admin, id);
      expect(deleted.rowCount).toBe(1);
      expect(await exists(id)).toBe(false);
    });

    it('lets an owner delete a project', async () => {
      const id = await freshBoard();
      const deleted = await deleteBoard(owner, id);
      expect(deleted.rowCount).toBe(1);
      expect(await exists(id)).toBe(false);
    });
  });
});
