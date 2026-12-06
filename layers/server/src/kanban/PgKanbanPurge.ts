import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import { errorName, type Logger } from '../shared/log';

/** A soft-deleted task or column can be restored for this many days. The purge removes it after this. */
export const PURGE_RETENTION_DAYS = 30;

/** The rows one camp's purge removed, by table, and the activity lines whose text it removed (the lines are kept). */
export interface PurgeCounts {
  tasks: number;
  subtasks: number;
  taskComments: number;
  boardColumns: number;
  activityLinesScrubbed: number;
}

/** A camp to purge and an admin or owner of it. The purge runs as that member, so row-level security applies. */
export interface PurgeCamp {
  orgId: string;
  /** NULL when the camp has no active owner or admin: such a camp cannot be purged and is skipped. */
  userId: string | null;
}

export interface PurgeRunTotals {
  camps: number;
  skipped: number;
  failed: number;
  tasks: number;
  subtasks: number;
  taskComments: number;
  boardColumns: number;
  activityLinesScrubbed: number;
}

const NO_COUNTS: PurgeCounts = {
  tasks: 0,
  subtasks: 0,
  taskComments: 0,
  boardColumns: 0,
  activityLinesScrubbed: 0,
};

/**
 * The camps that have a deleted task or column past the retention, with one active owner or admin of each. It reads ids only (no
 * titles, no contents). Migration 0008 defines the function: it is a definer, because a camp cannot be listed under row-level
 * security with no user in context, and it is granted to the request role only.
 */
export async function listCampsToPurge(pool: Pool, retentionDays = PURGE_RETENTION_DAYS): Promise<PurgeCamp[]> {
  const { rows } = await pool.query<{ org_id: string; user_id: string | null }>(
    `SELECT org_id, user_id FROM buxa_orgs_with_purgeable_board_rows($1::interval)`,
    [`${retentionDays} days`],
  );

  return rows.map(row => ({ orgId: row.org_id, userId: row.user_id }));
}

/**
 * Removes one camp's deleted tasks and columns that are past the retention, in one transaction, as the camp's admin or owner
 * under row-level security. The tasks are locked first, so no subtask or comment can be added to them while they go. Their
 * subtasks and comments go with them by the foreign keys (ON DELETE CASCADE, same camp). The activity text of the purged
 * tasks and columns is scrubbed before they go, because the activity line keeps its task id only until the task is deleted.
 * A column goes only when no task still refers to it. Rows deleted less than the retention ago are not touched.
 */
export async function purgeCampDeletedBoardRows(
  pool: Pool,
  camp: { orgId: string; userId: string },
  retentionDays = PURGE_RETENTION_DAYS,
): Promise<PurgeCounts> {
  const retention = `${retentionDays} days`;

  return withOrg(pool, camp.userId, camp.orgId, async db => {
    const counts = await removePurgeable(db, retention);
    await writePurgeAudit(db, camp.orgId, counts);

    return counts;
  });
}

/** The purge's work for one camp, inside its transaction. The camp's audit row is written after this by the caller. */
async function removePurgeable(db: PoolClient, retention: string): Promise<PurgeCounts> {
  const taskIds = await lockPurgeableTasks(db, retention);
  const columnIds = await lockPurgeableColumns(db, retention, taskIds);
  if (taskIds.length === 0 && columnIds.length === 0) {
    return NO_COUNTS;
  }

  const subtasks = taskIds.length === 0 ? 0 : await countChildren(db, 'subtasks', taskIds);
  const taskComments = taskIds.length === 0 ? 0 : await countChildren(db, 'task_comments', taskIds);

  const { rows: scrubbed } = await db.query<{ n: number }>(
    `SELECT buxa_scrub_purged_board_activity($1::uuid[], $2::uuid[], $3::interval)::integer AS n`,
    [taskIds, columnIds, retention],
  );

  const tasks = await db.query(
    `DELETE FROM tasks WHERE id = ANY($1::uuid[]) AND deleted_at IS NOT NULL AND deleted_at < now() - $2::interval`,
    [taskIds, retention],
  );
  const boardColumns = await db.query(
    `DELETE FROM board_columns c
      WHERE c.id = ANY($1::uuid[]) AND c.deleted_at IS NOT NULL AND c.deleted_at < now() - $2::interval
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.column_id = c.id)`,
    [columnIds, retention],
  );

  return {
    tasks: tasks.rowCount ?? 0,
    subtasks,
    taskComments,
    boardColumns: boardColumns.rowCount ?? 0,
    activityLinesScrubbed: scrubbed[0]?.n ?? 0,
  };
}

/**
 * One audit row per camp per purge run: the counts by table, and the time (audit_log.at, the transaction's time). It has no actor
 * (a system job, as the gate's check-in rows do), and no title, name or content. The camp's admin and owner can read it (audit_read).
 */
async function writePurgeAudit(db: PoolClient, orgId: string, counts: PurgeCounts): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data) VALUES ($1::uuid, NULL, 'board.purge', 'camp', $2::text, $3::jsonb)`,
    [
      orgId,
      orgId,
      JSON.stringify({
        tasks: counts.tasks,
        subtasks: counts.subtasks,
        task_comments: counts.taskComments,
        board_columns: counts.boardColumns,
        activity_lines_scrubbed: counts.activityLinesScrubbed,
      }),
    ],
  );
}

/**
 * Purges one camp and writes its log line: the camp id, the rows removed by table and the time. A camp with no admin or owner is
 * skipped, and a camp that fails is logged by its error name, so one camp never stops the run. The log holds no title, name or
 * content. Returns the outcome, so the run can count it.
 */
export async function purgeCampAndLog(
  pool: Pool,
  camp: PurgeCamp,
  logger: Logger,
  retentionDays = PURGE_RETENTION_DAYS,
): Promise<'purged' | 'skipped' | 'failed'> {
  if (camp.userId === null) {
    logger.warn({ event: 'board_purge.skipped', camp_id: camp.orgId, reason: 'no active owner or admin' });

    return 'skipped';
  }
  try {
    const counts = await purgeCampDeletedBoardRows(pool, { orgId: camp.orgId, userId: camp.userId }, retentionDays);
    logger.info({
      event: 'board_purge.camp',
      camp_id: camp.orgId,
      tasks_removed: counts.tasks,
      subtasks_removed: counts.subtasks,
      task_comments_removed: counts.taskComments,
      board_columns_removed: counts.boardColumns,
      activity_lines_scrubbed: counts.activityLinesScrubbed,
      at: new Date().toISOString(),
    });

    return 'purged';
  } catch (error) {
    logger.error({
      event: 'board_purge.failed',
      camp_id: camp.orgId,
      error: errorName(error),
      at: new Date().toISOString(),
    });

    return 'failed';
  }
}

/**
 * Purges every camp that has rows to purge, one camp at a time, each under its own row-level security. Running it twice is safe:
 * the second run finds nothing past the retention.
 */
export async function purgeDeletedBoardRowsEverywhere(
  pool: Pool,
  logger: Logger,
  retentionDays = PURGE_RETENTION_DAYS,
): Promise<PurgeRunTotals> {
  const camps = await listCampsToPurge(pool, retentionDays);
  const totals: PurgeRunTotals = {
    camps: camps.length,
    skipped: 0,
    failed: 0,
    tasks: 0,
    subtasks: 0,
    taskComments: 0,
    boardColumns: 0,
    activityLinesScrubbed: 0,
  };

  for (const camp of camps) {
    const outcome = await purgeCampAndLog(pool, camp, logger, retentionDays);
    if (outcome === 'skipped') {
      totals.skipped += 1;
    } else if (outcome === 'failed') {
      totals.failed += 1;
    }
  }

  return totals;
}

async function lockPurgeableTasks(db: PoolClient, retention: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < now() - $1::interval ORDER BY id FOR UPDATE`,
    [retention],
  );

  return rows.map(row => row.id);
}

/** A column is purgeable when it is past the retention and no task outside this run still refers to it. */
async function lockPurgeableColumns(db: PoolClient, retention: string, taskIds: string[]): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT c.id FROM board_columns c
      WHERE c.deleted_at IS NOT NULL AND c.deleted_at < now() - $1::interval
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.column_id = c.id AND NOT (t.id = ANY($2::uuid[])))
      ORDER BY c.id FOR UPDATE`,
    [retention, taskIds],
  );

  return rows.map(row => row.id);
}

/** Counts the rows of a child table that belong to the tasks about to be purged. The table name is a constant from this file. */
async function countChildren(db: PoolClient, table: 'subtasks' | 'task_comments', taskIds: string[]): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::integer AS n FROM ${table} WHERE task_id = ANY($1::uuid[])`,
    [taskIds],
  );

  return rows[0]?.n ?? 0;
}
