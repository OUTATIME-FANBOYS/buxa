import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor, Role } from '@buxa/domain';
import { kanbanRepositoryContract, type KanbanFixture } from './kanbanRepository.contract';
import { PgKanbanRepository } from './PgKanbanRepository';
import { purgeCampDeletedBoardRows } from './PgKanbanPurge';
import {
  BoardVersionConflictError,
  ColumnVersionConflictError,
  KanbanValidationError,
  TaskVersionConflictError,
} from './errors';

const url = process.env.DATABASE_URL;

/** Two camps with random slugs. Camp A has an owner and a staff member; camp B has an owner who is not in camp A. */
async function createFixture(pool: pg.Pool): Promise<KanbanFixture & { viewer: Actor; staff: Actor }> {
  const tag = randomBytes(6).toString('hex');
  const orgA = await insertCamp(pool, `board-a-${tag}`);
  const orgB = await insertCamp(pool, `board-b-${tag}`);
  const ownerA = await insertUser(pool, `owner-a-${tag}@example.test`);
  const ownerB = await insertUser(pool, `owner-b-${tag}@example.test`);
  const staffA = await insertUser(pool, `staff-a-${tag}@example.test`);
  const viewerA = await insertUser(pool, `viewer-a-${tag}@example.test`);
  const adminA = await insertUser(pool, `admin-a-${tag}@example.test`);
  const secondOwnerA = await insertUser(pool, `owner-a2-${tag}@example.test`);
  await addMember(pool, orgA, ownerA, 'owner');
  await addMember(pool, orgA, secondOwnerA, 'owner');
  await addMember(pool, orgA, staffA, 'staff');
  await addMember(pool, orgA, viewerA, 'viewer');
  await addMember(pool, orgA, adminA, 'admin');
  await addMember(pool, orgB, ownerB, 'owner');
  const camperId = (
    await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES ($1, 'Mia', 'Park', '2016-03-01', '+1 555 0100') RETURNING id`,
      [orgA],
    )
  ).rows[0].id;

  return {
    repo: new PgKanbanRepository(pool),
    actor: { userId: ownerA, orgId: orgA, role: 'owner' },
    otherActor: { userId: ownerB, orgId: orgB, role: 'owner' },
    memberId: staffA,
    staff: { userId: staffA, orgId: orgA, role: 'staff' },
    viewer: { userId: viewerA, orgId: orgA, role: 'viewer' },
    admin: { userId: adminA, orgId: orgA, role: 'admin' },
    secondOwner: { userId: secondOwnerA, orgId: orgA, role: 'owner' },
    camperId,
    close: async () => {
      await pool.query('DELETE FROM orgs WHERE id = ANY($1::uuid[])', [[orgA, orgB]]);
    },
  };
}

async function insertCamp(pool: pg.Pool, slug: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO orgs (name, slug, timezone) VALUES ('Board test camp', $1, 'Australia/Sydney') RETURNING id`,
    [slug],
  );

  return rows[0].id;
}

async function insertUser(pool: pg.Pool, email: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, name) VALUES ($1, 'Board tester') RETURNING id`,
    [email],
  );

  return rows[0].id;
}

async function addMember(pool: pg.Pool, orgId: string, userId: string, role: Role): Promise<void> {
  await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [orgId, userId, role]);
}

describe.skipIf(!url)('PgKanbanRepository', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  // The shared contract, on a real database: row-level security, the foreign keys and the check constraints apply here.
  kanbanRepositoryContract(() => createFixture(pool));

  describe('row-level security', () => {
    it('hides another camp’s boards and tasks, whichever camp the request names', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.otherActor, {
          name: 'Camp B only',
          description: '',
          deadline: null,
        });

        expect(await fx.repo.listBoards(fx.actor.userId, fx.actor.orgId)).toEqual([]);
        expect(await fx.repo.listBoards(fx.actor.userId, fx.otherActor.orgId)).toEqual([]);
        expect((await fx.repo.listBoards(fx.otherActor.userId, fx.otherActor.orgId)).map(b => b.name)).toEqual([
          'Camp B only',
        ]);

        const direct = await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
          db.query<{ n: number }>(`SELECT count(*)::int AS n FROM projects WHERE id = $1`, [board.id]),
        );
        expect(direct.rows[0].n).toBe(0);
      } finally {
        await fx.close();
      }
    });

    it('lets a viewer read the board but not write to it (the database refuses the insert)', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Camp A',
          description: '',
          deadline: null,
          memberIds: [fx.viewer.userId],
        });
        expect((await fx.repo.listBoards(fx.viewer.userId, fx.viewer.orgId)).map(b => b.id)).toEqual([board.id]);

        const todo = board.columns.find(c => c.name === 'To Do');
        await expect(
          fx.repo.createTask(fx.viewer, board.id, {
            columnId: todo?.id ?? '',
            title: 'Not allowed',
            description: '',
            priority: 'medium',
            assigneeId: null,
            start: null,
            due: null,
          }),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await fx.close();
      }
    });

    it('shows an owner a project they are not on, and hides it from staff who are not on it', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Owner not on it',
          description: '',
          deadline: null,
          memberIds: [],
        });
        const countFor = (who: Actor) =>
          withOrg(pool, who.userId, who.orgId, db =>
            db.query<{ n: number }>(`SELECT count(*)::int AS n FROM projects WHERE id = $1`, [board.id]),
          );

        expect((await countFor(fx.secondOwner)).rows[0].n).toBe(1);
        expect((await countFor(fx.staff)).rows[0].n).toBe(0);

        const todo = board.columns.find(c => c.name === 'To Do');
        await withOrg(pool, fx.secondOwner.userId, fx.secondOwner.orgId, db =>
          db.query(
            `INSERT INTO tasks (org_id, project_id, column_id, title, priority, position)
             VALUES ($1, $2, $3, 'Owner task', 'medium', 1)`,
            [fx.secondOwner.orgId, board.id, todo?.id ?? ''],
          ),
        );
        await expect(
          withOrg(pool, fx.staff.userId, fx.staff.orgId, db =>
            db.query(
              `INSERT INTO tasks (org_id, project_id, column_id, title, priority, position)
               VALUES ($1, $2, $3, 'Not allowed', 'medium', 2)`,
              [fx.staff.orgId, board.id, todo?.id ?? ''],
            ),
          ),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await fx.close();
      }
    });

    it('lets staff create a task but not delete one (tasks:delete is admin and up)', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Camp A',
          description: '',
          deadline: null,
          memberIds: [fx.staff.userId],
        });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.staff, board.id, {
          columnId: todo,
          title: 'Staff task',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });

        // A soft delete is an update of the row. The staff update policy would allow it, so the soft-delete trigger refuses it.
        await expect(fx.repo.deleteTask(fx.staff, task.id)).rejects.toThrow(/admin or owner/);
        expect(await fx.repo.listTasks(fx.staff.userId, fx.staff.orgId, board.id)).toHaveLength(1);
      } finally {
        await fx.close();
      }
    });

    it('lets staff add a task but not create a board (tasks:manage_board is admin and up)', async () => {
      const fx = await createFixture(pool);
      try {
        await expect(
          fx.repo.createBoard(fx.staff, { name: 'Staff board', description: '', deadline: null }),
        ).rejects.toThrow(/row-level security/);
      } finally {
        await fx.close();
      }
    });

    it('keeps the activity log append-only: the request role cannot update or delete a line', async () => {
      const fx = await createFixture(pool);
      try {
        await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        await expect(
          withOrg(pool, fx.actor.userId, fx.actor.orgId, db => db.query(`UPDATE project_activity SET verb = 'edited'`)),
        ).rejects.toThrow(/permission denied/);
        await expect(
          withOrg(pool, fx.actor.userId, fx.actor.orgId, db => db.query(`DELETE FROM project_activity`)),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await fx.close();
      }
    });
  });

  describe('task versions and the change marker, on the database', () => {
    it('stores the version in the same transaction as the write, and a refused write leaves it and the row alone', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Plan the trip',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: '2027-07-10',
          due: null,
        });
        const stored = async () =>
          (
            await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
              db.query<{ version: number; title: string; due: string | null }>(
                `SELECT version, title, to_char(due_on, 'YYYY-MM-DD') AS due FROM tasks WHERE id = $1`,
                [task.id],
              ),
            )
          ).rows[0];

        const saved = await fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Plan the bus trip' });
        expect(saved.version).toBe(2);
        expect(await stored()).toEqual({ version: 2, title: 'Plan the bus trip', due: null });

        // Due before start is refused after the row is locked and the version checked: the whole write rolls back.
        await expect(
          fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 2, title: 'Half saved', due: '2027-07-01' }),
        ).rejects.toBeInstanceOf(KanbanValidationError);
        expect(await stored()).toEqual({ version: 2, title: 'Plan the bus trip', due: null });
      } finally {
        await fx.close();
      }
    });

    it('lets exactly one of two simultaneous edits made from the same version through', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Race',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });

        const results = await Promise.allSettled([
          fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'First' }),
          fx.repo.updateTask(fx.actor, task.id, { expectedVersion: 1, title: 'Second' }),
        ]);

        const won = results.filter(r => r.status === 'fulfilled');
        const lost = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(won).toHaveLength(1);
        expect(lost).toHaveLength(1);
        expect(lost[0].reason).toBeInstanceOf(TaskVersionConflictError);
        const [after] = await fx.repo.listTasks(fx.actor.userId, fx.actor.orgId, board.id);
        expect(after.version).toBe(2);
      } finally {
        await fx.close();
      }
    });

    it('reads the change marker from the board row: a revision that goes up on every write, and the time of the last one', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Counted',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });
        await fx.repo.addComment(fx.actor, task.id, { body: 'One more change' });

        const marker = await fx.repo.boardChanges(fx.actor.userId, fx.actor.orgId, board.id);
        const row = (
          await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
            db.query<{ changed_at: Date; revision: string }>(
              `SELECT changed_at, revision::text AS revision FROM projects WHERE id = $1`,
              [board.id],
            ),
          )
        ).rows[0];

        expect(marker.revision).toBe(Number(row?.revision));
        expect(marker.revision).toBeGreaterThan(0);
        expect(marker.changedAt).toBe(row?.changed_at.toISOString());
      } finally {
        await fx.close();
      }
    });

    it('moves the marker for a subtask change that writes no activity line, and not for a save that changes nothing', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp B', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Quiet',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });
        const revisionOf = async () => (await fx.repo.boardChanges(fx.actor.userId, fx.actor.orgId, board.id)).revision;

        const before = await revisionOf();
        await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
          db.query(`INSERT INTO subtasks (org_id, task_id, title) VALUES ($1, $2, 'Check the fence')`, [
            fx.actor.orgId,
            task.id,
          ]),
        );
        const afterSubtask = await revisionOf();
        expect(afterSubtask).toBeGreaterThan(before);

        await withOrg(pool, fx.actor.userId, fx.actor.orgId, db =>
          db.query(`UPDATE tasks SET title = title WHERE id = $1`, [task.id]),
        );
        expect(await revisionOf()).toBe(afterSubtask);
      } finally {
        await fx.close();
      }
    });
  });

  describe('positions, versions and soft delete, on the database', () => {
    /** Runs one SQL statement as the camp member `actor` (row-level security applies), and returns its rows. */
    const asMember = async <T extends object>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> =>
      (await withOrg(pool, actor.userId, actor.orgId, db => db.query<T>(sql, params))).rows;

    it('places two simultaneous moves into one gap at distinct positions, both kept', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const backlog = board.columns.find(c => c.name === 'Backlog')?.id ?? '';
        const input = (columnId: string, title: string) => ({
          columnId,
          title,
          description: '',
          priority: 'medium' as const,
          assigneeId: null,
          start: null,
          due: null,
        });
        const a = await fx.repo.createTask(fx.actor, board.id, input(todo, 'A'));
        const b = await fx.repo.createTask(fx.actor, board.id, input(todo, 'B'));
        const x = await fx.repo.createTask(fx.actor, board.id, input(backlog, 'X'));
        const y = await fx.repo.createTask(fx.actor, board.id, input(backlog, 'Y'));

        // Both moves read the gap before B at the same time. The column's placement lock makes the second wait for the first.
        const results = await Promise.allSettled([
          fx.repo.updateTask(fx.actor, x.id, { expectedVersion: 1, columnId: todo, beforeTaskId: b.id }),
          fx.repo.updateTask(fx.actor, y.id, { expectedVersion: 1, columnId: todo, beforeTaskId: b.id }),
        ]);
        expect(results.map(r => r.status)).toEqual(['fulfilled', 'fulfilled']);

        const ordered = (await fx.repo.listTasks(fx.actor.userId, fx.actor.orgId, board.id))
          .filter(t => t.columnId === todo)
          .map(t => t.id);
        expect(ordered).toHaveLength(4);
        expect(ordered[0]).toBe(a.id);
        expect(ordered[3]).toBe(b.id);
        const positions = await asMember<{ position: number }>(
          fx.actor,
          `SELECT position FROM tasks WHERE column_id = $1 AND deleted_at IS NULL`,
          [todo],
        );
        expect(new Set(positions.map(p => p.position)).size).toBe(4);
      } finally {
        await fx.close();
      }
    });

    it('orders two tasks that share a stored position by id, so the order never depends on the database', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const one = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'One',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });
        const two = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Two',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });
        // A duplicate position can exist from before the fractional rule. Written directly, as the owner, to model that state.
        await pool.query(`UPDATE tasks SET position = 7 WHERE id = ANY($1::uuid[])`, [[one.id, two.id]]);

        const ordered = (await fx.repo.listTasks(fx.actor.userId, fx.actor.orgId, board.id)).map(t => t.id);
        expect(ordered).toEqual([one.id, two.id].sort());
      } finally {
        await fx.close();
      }
    });

    it('stores a column and a board version, and a refused save changes neither the row nor the version', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do');
        if (!todo) {
          throw new Error('no To Do column');
        }
        await fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'Next' });
        await fx.repo.updateBoard(fx.actor, board.id, { expectedVersion: 1, name: 'Camp A renamed' });

        const refusedColumn = await fx.repo.updateColumn(fx.actor, todo.id, { expectedVersion: 1, name: 'Stale' }).then(
          () => null,
          (e: unknown) => e,
        );
        expect(refusedColumn).toBeInstanceOf(ColumnVersionConflictError);
        const refusedBoard = await fx.repo.updateBoard(fx.actor, board.id, { expectedVersion: 1, name: 'Stale' }).then(
          () => null,
          (e: unknown) => e,
        );
        expect(refusedBoard).toBeInstanceOf(BoardVersionConflictError);

        const [column] = await asMember<{ version: number; name: string }>(
          fx.actor,
          `SELECT version, name FROM project_columns WHERE id = $1`,
          [todo.id],
        );
        const [stored] = await asMember<{ version: number; name: string }>(
          fx.actor,
          `SELECT version, name FROM projects WHERE id = $1`,
          [board.id],
        );
        expect(column).toEqual({ version: 2, name: 'Next' });
        expect(stored).toEqual({ version: 2, name: 'Camp A renamed' });
      } finally {
        await fx.close();
      }
    });

    it('refuses a staff member who tries to soft-delete a task through the update policy', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Camp A',
          description: '',
          deadline: null,
          memberIds: [fx.staff.userId],
        });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const task = await fx.repo.createTask(fx.actor, board.id, {
          columnId: todo,
          title: 'Staff cannot delete',
          description: '',
          priority: 'medium',
          assigneeId: null,
          start: null,
          due: null,
        });

        await expect(
          asMember(fx.staff, `UPDATE tasks SET deleted_at = now() WHERE id = $1`, [task.id]),
        ).rejects.toThrow(/admin or owner/);
        const [row] = await asMember<{ deleted_at: Date | null }>(
          fx.actor,
          `SELECT deleted_at FROM tasks WHERE id = $1`,
          [task.id],
        );
        expect(row.deleted_at).toBeNull();
      } finally {
        await fx.close();
      }
    });

    it('refuses a restore after the 30-day window, and the purge removes only the rows past it', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, { name: 'Camp A', description: '', deadline: null });
        const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
        const input = (title: string) => ({
          columnId: todo,
          title,
          description: '',
          priority: 'medium' as const,
          assigneeId: null,
          start: null,
          due: null,
        });
        const old = await fx.repo.createTask(fx.actor, board.id, input('Old'));
        const recent = await fx.repo.createTask(fx.actor, board.id, input('Recent'));
        await fx.repo.deleteTask(fx.actor, old.id);
        await fx.repo.deleteTask(fx.actor, recent.id);
        const review = await fx.repo.createColumn(fx.actor, board.id, { name: 'Review', kind: 'active' });
        await fx.repo.deleteColumn(fx.actor, review.id, { expectedVersion: 1, moveToColumnId: todo });

        // Backdate the old task and the column to 31 days ago. The owner does it through the database, so the trigger allows it.
        await asMember(fx.actor, `UPDATE tasks SET deleted_at = now() - interval '31 days' WHERE id = $1`, [old.id]);
        await asMember(fx.actor, `UPDATE project_columns SET deleted_at = now() - interval '31 days' WHERE id = $1`, [
          review.id,
        ]);

        await expect(fx.repo.restoreTask(fx.actor, old.id)).rejects.toThrow(/30 days/);
        await expect(fx.repo.restoreColumn(fx.actor, review.id)).rejects.toBeInstanceOf(KanbanValidationError);

        const counts = await purgeCampDeletedBoardRows(pool, { orgId: fx.actor.orgId, userId: fx.actor.userId });
        expect(counts.tasks).toBeGreaterThanOrEqual(1);
        expect(counts.boardColumns).toBeGreaterThanOrEqual(1);

        const left = await asMember<{ id: string }>(fx.actor, `SELECT id FROM tasks WHERE id = ANY($1::uuid[])`, [
          [old.id, recent.id],
        ]);
        expect(left.map(r => r.id)).toEqual([recent.id]);
        const gone = await asMember<{ id: string }>(fx.actor, `SELECT id FROM project_columns WHERE id = $1`, [
          review.id,
        ]);
        expect(gone).toEqual([]);
        // The recent one is still restorable, and it comes back.
        expect((await fx.repo.restoreTask(fx.actor, recent.id)).title).toBe('Recent');
      } finally {
        await fx.close();
      }
    });
  });

  // Project membership, read through the app role (withOrg switches to buxa_app), not the owner role. The database, not the service,
  // decides what a camp member sees of a project they are not on.
  describe('project membership (app role)', () => {
    const asAppRole = async <T extends object>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> =>
      (await withOrg(pool, actor.userId, actor.orgId, db => db.query<T>(sql, params))).rows;

    it('hides a project, its columns, activity and members from a camp member who is not on it', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Private',
          description: '',
          deadline: null,
          memberIds: [],
        });

        expect(await asAppRole(fx.staff, `SELECT id FROM projects WHERE id = $1`, [board.id])).toEqual([]);
        expect(await asAppRole(fx.staff, `SELECT id FROM project_columns WHERE project_id = $1`, [board.id])).toEqual(
          [],
        );
        expect(await asAppRole(fx.staff, `SELECT id FROM project_activity WHERE project_id = $1`, [board.id])).toEqual(
          [],
        );
        expect(
          await asAppRole(fx.staff, `SELECT person_id FROM project_members WHERE project_id = $1`, [board.id]),
        ).toEqual([]);
        const [seen] = await asAppRole<{ ok: boolean }>(fx.staff, `SELECT public.can_see_project($1) AS ok`, [
          board.id,
        ]);
        expect(seen.ok).toBe(false);
      } finally {
        await fx.close();
      }
    });

    it('shows the project and its members to a member once they are added', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Shared',
          description: '',
          deadline: null,
          memberIds: [],
        });
        await fx.repo.addProjectMember(fx.actor, board.id, fx.staff.userId);

        expect(await asAppRole(fx.staff, `SELECT id FROM projects WHERE id = $1`, [board.id])).toHaveLength(1);
        expect(
          await asAppRole(fx.staff, `SELECT id FROM project_columns WHERE project_id = $1`, [board.id]),
        ).toHaveLength(5);
        const members = await asAppRole<{ person_id: string }>(
          fx.staff,
          `SELECT person_id FROM project_members WHERE project_id = $1`,
          [board.id],
        );
        expect(members.map(m => m.person_id).sort()).toEqual([fx.actor.userId, fx.staff.userId].sort());
      } finally {
        await fx.close();
      }
    });

    it('shows every project to an admin, whether or not they are on it', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Hidden',
          description: '',
          deadline: null,
          memberIds: [],
        });

        expect(await asAppRole(fx.admin, `SELECT id FROM projects WHERE id = $1`, [board.id])).toHaveLength(1);
        expect(
          await asAppRole(fx.admin, `SELECT person_id FROM project_members WHERE project_id = $1`, [board.id]),
        ).toHaveLength(1);
      } finally {
        await fx.close();
      }
    });

    it('refuses a staff member who is on the project from adding someone at the database', async () => {
      const fx = await createFixture(pool);
      try {
        const board = await fx.repo.createBoard(fx.actor, {
          name: 'Staff on it',
          description: '',
          deadline: null,
          memberIds: [fx.staff.userId],
        });

        await expect(
          asAppRole(
            fx.staff,
            `INSERT INTO project_members (org_id, project_id, person_id, role) VALUES ($1, $2, $3, 'member')`,
            [fx.staff.orgId, board.id, fx.viewer.userId],
          ),
        ).rejects.toThrow(/row-level security/);
        expect(await fx.repo.listProjectMembers(fx.actor.userId, fx.actor.orgId, board.id)).toHaveLength(2);
      } finally {
        await fx.close();
      }
    });
  });
});
