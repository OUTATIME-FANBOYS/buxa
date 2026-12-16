import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { buildProjectSummary, type Actor } from '@buxa/domain';
import { PgProjectSummaryRepository } from './PgProjectSummaryRepository';

/*
 * The Postgres summary repository (migration 0026): visibility through the repository, the audit row each stored summary writes, and
 * the narrow input the summary agent reads. The row-level policies themselves are tested in libs/db/test/project-summaries.pg.test.ts.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('project summary repository on Postgres (migration 0026)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgProjectSummaryRepository(pool);
  const tag = randomBytes(6).toString('hex');

  let orgId = '';
  let owner = '';
  let editor = '';
  let outsider = '';
  let boardId = '';

  const as = (userId: string): Actor => ({ userId, orgId, role: 'staff' });

  beforeAll(async () => {
    await migrate(pool);
    orgId = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Summary repo', $1, 'Australia/Sydney') RETURNING id`,
        [`summary-repo-${tag}`],
      )
    ).rows[0].id;

    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'repo-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 3) n RETURNING id`,
      [tag],
    );
    [owner, editor, outsider] = users.rows.map(r => r.id);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff'), ($1, $4, 'staff')`,
      [orgId, owner, editor, outsider],
    );

    boardId = randomUUID();
    await withOrg(pool, owner, orgId, async db => {
      await db.query(`INSERT INTO boards (id, org_id, name, created_by) VALUES ($1, $2, 'Summer registration', $3)`, [
        boardId,
        orgId,
        owner,
      ]);
      await db.query(
        `INSERT INTO project_members (org_id, board_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
        [orgId, boardId, owner],
      );
    });
    await pool.query(
      `INSERT INTO project_members (org_id, board_id, person_id, role, access) VALUES ($1, $2, $3, 'member', 'edit')`,
      [orgId, boardId, editor],
    );

    // Columns are the admin's to make; tasks, comments and activity are the staff member's.
    const cols = await withOrg(pool, owner, orgId, db =>
      db.query<{ id: string; name: string }>(
        `INSERT INTO board_columns (org_id, board_id, name, kind, position) VALUES
           ($1, $2, 'To do', 'open', 1), ($1, $2, 'Blocked', 'active', 2), ($1, $2, 'Done', 'done', 3)
         RETURNING id, name`,
        [orgId, boardId],
      ),
    );
    await withOrg(pool, editor, orgId, async db => {
      const col = (name: string) => cols.rows.find(c => c.name === name)?.id ?? '';
      // Text that must never reach the summary input: a description, a comment and a subtask.
      await db.query(
        `INSERT INTO tasks (org_id, board_id, column_id, title, description, due_on, position) VALUES
           ($1, $2, $3, 'Waiting on quotes', 'SECRET-DESCRIPTION', (now() AT TIME ZONE 'Australia/Sydney')::date + 2, 1),
           ($1, $2, $4, 'Book the bus', 'SECRET-DESCRIPTION-2', NULL, 2)`,
        [orgId, boardId, col('Blocked'), col('To do')],
      );
      const tasks = await db.query<{ id: string; title: string }>('SELECT id, title FROM tasks WHERE board_id = $1', [
        boardId,
      ]);
      const waiting = tasks.rows.find(t => t.title === 'Waiting on quotes')?.id ?? '';
      await db.query(
        `INSERT INTO task_comments (org_id, task_id, author_id, body) VALUES ($1, $2, $3, 'SECRET-COMMENT')`,
        [orgId, waiting, editor],
      );
      await db.query(`INSERT INTO subtasks (org_id, task_id, title) VALUES ($1, $2, 'SECRET-SUBTASK')`, [
        orgId,
        waiting,
      ]);
      // A move to Done two days ago (inside the week), and one twenty days ago (outside it).
      await db.query(
        `INSERT INTO board_activity (org_id, board_id, task_id, task_title, actor_id, verb, detail, at, column_id)
         VALUES ($1, $2, $3, 'Book the bus', $4, 'moved', 'to Done', now() - interval '2 days', $5),
                ($1, $2, $3, 'Book the bus', $4, 'moved', 'to Done', now() - interval '20 days', $5)`,
        [orgId, boardId, waiting, editor, col('Done')],
      );
    });
  });

  afterAll(async () => {
    await pool.query('DELETE FROM orgs WHERE id = $1', [orgId]);
    await pool.end();
  });

  it('the input holds only titles, column names, due days, finished flags and the moves of the last week', async () => {
    const input = await repo.readInput(as(editor), boardId);
    expect(input).not.toBeNull();
    expect(Object.keys(input ?? {}).sort()).toEqual(['columns', 'moves', 'projectName', 'tasks', 'today']);
    expect(input?.tasks.map(t => t.title).sort()).toEqual(['Book the bus', 'Waiting on quotes']);
    expect(input?.tasks.find(t => t.title === 'Waiting on quotes')).toMatchObject({
      columnName: 'Blocked',
      done: false,
    });
    expect(input?.moves).toHaveLength(1);
    expect(input?.moves[0]).toMatchObject({ taskTitle: 'Book the bus', toColumn: 'Done' });
    expect(input?.moves[0].movedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('no description, comment or subtask text is in the input, so none can reach the summary', async () => {
    const input = await repo.readInput(as(editor), boardId);
    const text = JSON.stringify(input);
    expect(text).not.toContain('SECRET-');
  });

  it('the input has no task fields beyond the five the agent may read', async () => {
    const input = await repo.readInput(as(editor), boardId);
    for (const task of input?.tasks ?? []) {
      expect(Object.keys(task).sort()).toEqual(['columnName', 'columnSince', 'done', 'dueOn', 'title']);
    }
  });

  it('a project the person cannot see gives no input, no visibility and no list', async () => {
    const stranger = as(outsider);
    expect(await repo.readInput(stranger, boardId)).toBeNull();
    expect(await repo.isVisible(stranger, boardId)).toBe(false);
    expect(await repo.list(stranger, boardId, 20)).toEqual([]);
  });

  it('stores a summary for a visible project, returns it, and writes its audit row', async () => {
    const editorActor = as(editor);
    const input = await repo.readInput(editorActor, boardId);
    expect(input).not.toBeNull();
    const body = buildProjectSummary(requireInput(input));
    const stored = await repo.store(editorActor, { projectId: boardId, agentKey: 'summary', body });

    expect(stored).not.toBeNull();
    expect(stored?.agentKey).toBe('summary');
    expect(stored?.generatedBy).toBe(editor);
    expect(stored?.body.producedBy.kind).toBe('agent');

    const audit = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_log
        WHERE org_id = $1 AND action = 'project.summary_generate' AND entity_id = $2 AND data->>'summaryId' = $3`,
      [orgId, boardId, stored?.id ?? ''],
    );
    expect(Number(audit.rows[0].n)).toBe(1);

    const listed = await repo.list(editorActor, boardId, 20);
    expect(listed.map(s => s.id)).toContain(stored?.id);
  });

  it('a summary for a project the person cannot see is refused and writes nothing', async () => {
    const stranger = as(outsider);
    const body = buildProjectSummary({
      projectName: 'Summer registration',
      today: '2026-12-14',
      columns: [],
      tasks: [],
      moves: [],
    });
    expect(await repo.store(stranger, { projectId: boardId, agentKey: 'summary', body })).toBeNull();

    const count = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM project_summaries WHERE project_id = $1 AND generated_by = $2`,
      [boardId, outsider],
    );
    expect(Number(count.rows[0].n)).toBe(0);
  });
});

function requireInput<T>(input: T | null): T {
  if (!input) {
    throw new Error('expected the project input to be visible');
  }

  return input;
}
