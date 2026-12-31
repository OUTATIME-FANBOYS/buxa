import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { PgKanbanRepository } from './PgKanbanRepository';
import { listCampsToPurge, purgeCampAndLog, purgeCampDeletedBoardRows } from './PgKanbanPurge';
import { createLogger } from '../shared/log';

const url = process.env.DATABASE_URL;

interface Camp {
  orgId: string;
  owner: Actor;
  staff: Actor;
}

interface Seeded {
  boardId: string;
  todoId: string;
}

describe.skipIf(!url)('staff board purge, per camp under row-level security', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgKanbanRepository(pool);
  let campA: Camp;
  let campB: Camp;

  beforeAll(async () => {
    await migrate(pool);
    campA = await createCamp();
    campB = await createCamp();
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = ANY($1::uuid[])', [[campA.orgId, campB.orgId]]);
    await pool.end();
  });

  async function insertUser(): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Purge tester') RETURNING id`,
      [`purge-${randomBytes(6).toString('hex')}@example.test`],
    );

    return rows[0].id;
  }

  async function createCamp(): Promise<Camp> {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Purge test camp', $1, 'Australia/Sydney') RETURNING id`,
      [`purge-${randomBytes(6).toString('hex')}`],
    );
    const orgId = rows[0].id;
    const ownerId = await insertUser();
    const staffId = await insertUser();
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff')`, [
      orgId,
      ownerId,
      staffId,
    ]);

    return {
      orgId,
      owner: { userId: ownerId, orgId, role: 'owner' },
      staff: { userId: staffId, orgId, role: 'staff' },
    };
  }

  /** Runs a read or a write as the camp's admin under row-level security (the request role, through withOrg). */
  const asOwner = async <T extends object>(camp: Camp, sql: string, params: unknown[] = []): Promise<T[]> =>
    (await withOrg(pool, camp.owner.userId, camp.owner.orgId, db => db.query<T>(sql, params))).rows;

  /** A board with a task, a subtask and a comment, and the task deleted `daysAgo` days ago (null: still live). */
  async function seedTask(
    camp: Camp,
    title: string,
    daysAgo: number | null,
    commentBody = `Note about ${title}`,
  ): Promise<Seeded & { taskId: string }> {
    const board = await repo.createBoard(camp.owner, { name: `Board ${title}`, description: '', deadline: null });
    const todoId = board.columns.find(c => c.name === 'To Do')?.id ?? '';
    const task = await repo.createTask(camp.owner, board.id, {
      columnId: todoId,
      title,
      description: '',
      priority: 'medium',
      assigneeId: null,
      start: null,
      due: null,
    });
    await repo.addSubtask(camp.owner, task.id, { title: `Step for ${title}` });
    await repo.addComment(camp.owner, task.id, { body: commentBody });
    if (daysAgo !== null) {
      await repo.deleteTask(camp.owner, task.id);
      await backdateTask(camp, task.id, daysAgo);
    }

    return { boardId: board.id, todoId, taskId: task.id };
  }

  async function backdateTask(camp: Camp, taskId: string, daysAgo: number): Promise<void> {
    await asOwner(camp, `UPDATE tasks SET deleted_at = now() - make_interval(days => $2::int) WHERE id = $1`, [
      taskId,
      daysAgo,
    ]);
  }

  async function countRows(table: 'tasks' | 'subtasks' | 'task_comments', taskId: string): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::integer AS n FROM ${table} WHERE ${table === 'tasks' ? 'id' : 'task_id'} = $1`,
      [taskId],
    );

    return rows[0].n;
  }

  it('a purge in camp A never touches camp B, and runs as the camp admin under row-level security', async () => {
    const a = await seedTask(campA, 'Purge A old', 40);
    const b = await seedTask(campB, 'Purge B old', 40);

    const counts = await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });

    expect(counts.tasks).toBe(1);
    expect(await countRows('tasks', a.taskId)).toBe(0);
    expect(await countRows('tasks', b.taskId)).toBe(1);
    expect(await countRows('subtasks', b.taskId)).toBe(1);
    expect(await countRows('task_comments', b.taskId)).toBe(1);
  });

  it('a user of camp B sees none of camp A, and a staff member of camp A cannot purge (tasks:delete is admin and up)', async () => {
    const a = await seedTask(campA, 'Purge A guarded', 40);

    // A user of another camp is refused by row-level security (the audit row cannot be written for a camp they do not belong to),
    // and the transaction rolls back, so nothing of camp A is removed.
    await expect(purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campB.owner.userId })).rejects.toThrow(
      /row-level security/,
    );
    // A staff member of camp A is not refused here: the purge runs, and row-level security (tasks_admin_delete) removes nothing.
    // The cron only ever names an admin or owner of each camp (buxa_orgs_with_purgeable_project_rows), so this is the second guard.
    await expect(
      purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.staff.userId }),
    ).resolves.toMatchObject({ tasks: 0 });
    expect(await countRows('tasks', a.taskId)).toBe(1);

    // Clean up for the other tests: the camp admin purges it.
    await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });
  });

  it('keeps the rows deleted less than 30 days ago and removes only the older ones', async () => {
    const recent = await seedTask(campA, 'Purge recent', 29);
    const old = await seedTask(campA, 'Purge old', 31);

    await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });

    expect(await countRows('tasks', recent.taskId)).toBe(1);
    expect(await countRows('tasks', old.taskId)).toBe(0);
  });

  it('removes the old rows with their comments and subtasks, and nothing of them is left', async () => {
    const old = await seedTask(campA, 'Purge with children', 45);
    expect(await countRows('subtasks', old.taskId)).toBe(1);
    expect(await countRows('task_comments', old.taskId)).toBe(1);

    const counts = await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });

    expect(counts.subtasks).toBeGreaterThanOrEqual(1);
    expect(counts.taskComments).toBeGreaterThanOrEqual(1);
    expect(await countRows('tasks', old.taskId)).toBe(0);
    expect(await countRows('subtasks', old.taskId)).toBe(0);
    expect(await countRows('task_comments', old.taskId)).toBe(0);
  });

  it('scrubs the activity text of purged tasks and columns, and keeps the lines and the lines of live items', async () => {
    const board = await repo.createBoard(campA.owner, { name: 'Scrub board keeps', description: '', deadline: null });
    const todo = board.columns.find(c => c.name === 'To Do')?.id ?? '';
    const task = await repo.createTask(campA.owner, board.id, {
      columnId: todo,
      title: 'Secret Task Alpha',
      description: '',
      priority: 'medium',
      assigneeId: null,
      start: null,
      due: null,
    });
    await repo.deleteTask(campA.owner, task.id);
    await backdateTask(campA, task.id, 40);
    const column = await repo.createColumn(campA.owner, board.id, { name: 'Secret Column Gamma', kind: 'active' });
    await repo.deleteColumn(campA.owner, column.id, { expectedVersion: 1, moveToColumnId: todo });
    await asOwner(campA, `UPDATE project_columns SET deleted_at = now() - interval '40 days' WHERE id = $1`, [
      column.id,
    ]);

    const counts = await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });

    expect(counts.activityLinesScrubbed).toBeGreaterThanOrEqual(4);
    const lines = await pool.query<{ verb: string; task_title: string | null; detail: string }>(
      `SELECT verb, task_title, detail FROM project_activity WHERE project_id = $1 ORDER BY at`,
      [board.id],
    );
    const text = JSON.stringify(lines.rows);
    expect(text).not.toContain('Secret');
    expect(lines.rows.map(r => r.verb)).toEqual(
      expect.arrayContaining(['created', 'deleted', 'added column', 'deleted column']),
    );
    // The board line is not a purged item, so it keeps its text.
    expect(lines.rows.find(r => r.verb === 'created board')?.detail).toBe('Scrub board keeps');
  });

  it('logs one line per camp with counts and the time, and never a title, a name or a comment', async () => {
    const title = 'Log Title Delta';
    const column = 'Log Column Delta';
    const comment = 'Log comment Delta';
    const seeded = await seedTask(campA, title, 50, comment);
    const extra = await repo.createColumn(campA.owner, seeded.boardId, { name: column, kind: 'active' });
    await repo.deleteColumn(campA.owner, extra.id, { expectedVersion: 1, moveToColumnId: seeded.todoId });
    await asOwner(campA, `UPDATE project_columns SET deleted_at = now() - interval '50 days' WHERE id = $1`, [
      extra.id,
    ]);

    const lines: string[] = [];
    const logger = createLogger('info', line => lines.push(line));
    const outcome = await purgeCampAndLog(pool, { orgId: campA.orgId, userId: campA.owner.userId }, logger);

    expect(outcome).toBe('purged');
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(entry).toMatchObject({ event: 'board_purge.camp', camp_id: campA.orgId });
    expect(Object.keys(entry)).toEqual(
      expect.arrayContaining([
        'tasks_removed',
        'subtasks_removed',
        'task_comments_removed',
        'board_columns_removed',
        'activity_lines_scrubbed',
        'at',
      ]),
    );
    for (const forbidden of [title, column, comment, campA.owner.userId]) {
      expect(lines[0]).not.toContain(forbidden);
    }
  });

  it('lists only the camps with rows past the retention, as ids', async () => {
    const old = await seedTask(campB, 'List old', 60);
    const camps = await listCampsToPurge(pool);
    const mine = camps.find(c => c.orgId === campB.orgId);

    expect(mine?.userId).not.toBeNull();
    expect(Object.keys(camps[0] ?? {}).sort()).toEqual(['orgId', 'userId']);
    await purgeCampDeletedBoardRows(pool, { orgId: campB.orgId, userId: campB.owner.userId });
    expect(await countRows('tasks', old.taskId)).toBe(0);
  });

  it('does not list a camp whose board rows are all within the retention', async () => {
    const camp = await createCamp();
    await seedTask(camp, 'List recent only', 5);
    await seedTask(camp, 'List live only', null);
    try {
      const camps = await listCampsToPurge(pool);

      expect(camps.map(c => c.orgId)).not.toContain(camp.orgId);
    } finally {
      await pool.query('DELETE FROM orgs WHERE id = $1', [camp.orgId]);
    }
  });

  it('lists a camp with no active owner or admin with a null user id, so the job skips it', async () => {
    const camp = await createCamp();
    await seedTask(camp, 'List without admin', 40);
    await pool.query('DELETE FROM org_members WHERE org_id = $1 AND user_id = $2', [camp.orgId, camp.owner.userId]);
    try {
      const mine = (await listCampsToPurge(pool)).find(c => c.orgId === camp.orgId);

      expect(mine).toEqual({ orgId: camp.orgId, userId: null });
    } finally {
      await pool.query('DELETE FROM orgs WHERE id = $1', [camp.orgId]);
    }
  });

  it('writes one audit row per camp per run, with counts only, readable by the admin and owner and not by staff', async () => {
    const title = 'Audit title Epsilon';
    await seedTask(campA, title, 40);
    const readAudit = (camp: Camp, userId: string) =>
      withOrg(pool, userId, camp.orgId, db =>
        db.query<{
          action: string;
          entity: string;
          entity_id: string;
          actor_id: string | null;
          data: Record<string, unknown>;
        }>(`SELECT action, entity, entity_id, actor_id, data FROM audit_log WHERE action = 'board.purge' ORDER BY at`),
      ).then(r => r.rows);
    const before = (await readAudit(campA, campA.owner.userId)).length;

    await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });

    const rows = await readAudit(campA, campA.owner.userId);
    expect(rows.length - before).toBe(1);
    const row = rows[rows.length - 1];
    expect(row).toMatchObject({ action: 'board.purge', entity: 'camp', entity_id: campA.orgId, actor_id: null });
    expect(Object.keys(row.data).sort()).toEqual(
      ['activity_lines_scrubbed', 'project_columns', 'subtasks', 'task_comments', 'tasks'].sort(),
    );
    expect(JSON.stringify(row)).not.toContain(title);
    expect(await readAudit(campA, campA.staff.userId)).toEqual([]);

    // A run with nothing left to purge still writes its one row for the camp.
    await purgeCampDeletedBoardRows(pool, { orgId: campA.orgId, userId: campA.owner.userId });
    const after = await readAudit(campA, campA.owner.userId);
    expect(after.length - rows.length).toBe(1);
    expect(after[after.length - 1].data).toMatchObject({ tasks: 0 });
  });
});
