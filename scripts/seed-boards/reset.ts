import type pg from 'pg';
import { SEED_MARKER } from './data';

/*
 * Deletes the rows the board seed created, and nothing else. A row is the seed's when it carries SEED_MARKER (migration 0009).
 *
 * Rows that people created after the seed (a comment on a seeded task, a task added to a seeded column, an activity line from an edit)
 * are not tagged, so they are never deleted. Deleting a seeded row is kept to the cases where nothing that is not the seed's still
 * depends on it: a task with another person's comment, or a column that holds another person's task, stays. The steps run in order
 * in one transaction, and the dry run rolls the same steps back, so the plan it prints is exactly what a real run deletes.
 */

export interface BoardResetCounts {
  activity: number;
  comments: number;
  subtasks: number;
  tasks: number;
  members: number;
  columns: number;
  boards: number;
}

export interface BoardResetResult {
  deleted: BoardResetCounts;
  /** Seed rows that stay because a row that is not the seed's still depends on them. */
  kept: { tasks: number; columns: number; boards: number };
  dryRun: boolean;
}

async function count(client: pg.PoolClient, sql: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(sql, [SEED_MARKER]);

  return rows[0]?.n ?? 0;
}

/**
 * Runs the reset on the migration login (owner). With `dryRun`, the same statements run and are rolled back, so the counts are the
 * ones a real run would delete.
 */
export async function resetBoardSeed(owner: pg.Pool, options: { dryRun: boolean }): Promise<BoardResetResult> {
  const client = await owner.connect();
  try {
    await client.query('BEGIN');
    const deleted: BoardResetCounts = {
      // Activity lines first: they point at tasks (ON DELETE SET NULL), so the seed's own lines go before the tasks they name.
      activity: await count(
        client,
        'WITH d AS (DELETE FROM project_activity WHERE seed_marker = $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      ),
      comments: await count(
        client,
        'WITH d AS (DELETE FROM task_comments WHERE seed_marker = $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      ),
      subtasks: await count(
        client,
        'WITH d AS (DELETE FROM subtasks WHERE seed_marker = $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      ),
      // A seeded task stays while anything that is not the seed's still refers to it.
      tasks: await count(
        client,
        `WITH d AS (
           DELETE FROM tasks t
            WHERE t.seed_marker = $1
              AND NOT EXISTS (SELECT 1 FROM task_comments c WHERE c.task_id = t.id)
              AND NOT EXISTS (SELECT 1 FROM subtasks s WHERE s.task_id = t.id)
              AND NOT EXISTS (SELECT 1 FROM project_activity a WHERE a.task_id = t.id)
           RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
      ),
      members: await count(
        client,
        'WITH d AS (DELETE FROM project_members WHERE seed_marker = $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      ),
      // A seeded column stays while a task (or an activity line that names it) that is not the seed's is in it.
      columns: await count(
        client,
        `WITH d AS (
           DELETE FROM project_columns bc
            WHERE bc.seed_marker = $1
              AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.column_id = bc.id)
              AND NOT EXISTS (SELECT 1 FROM project_activity a WHERE a.column_id = bc.id)
           RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
      ),
      // A seeded board goes only when nothing that is not the seed's is left on it (the board's rows cascade on delete).
      boards: await count(
        client,
        `WITH d AS (
           DELETE FROM projects b
            WHERE b.seed_marker = $1
              AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.project_id = b.id)
              AND NOT EXISTS (SELECT 1 FROM project_columns bc WHERE bc.project_id = b.id)
              AND NOT EXISTS (SELECT 1 FROM project_activity a WHERE a.project_id = b.id)
              AND NOT EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = b.id)
           RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
      ),
    };
    const kept = {
      tasks: await count(client, 'SELECT count(*)::int AS n FROM tasks WHERE seed_marker = $1'),
      columns: await count(client, 'SELECT count(*)::int AS n FROM project_columns WHERE seed_marker = $1'),
      boards: await count(client, 'SELECT count(*)::int AS n FROM projects WHERE seed_marker = $1'),
    };
    await client.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');

    return { deleted, kept, dryRun: options.dryRun };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
