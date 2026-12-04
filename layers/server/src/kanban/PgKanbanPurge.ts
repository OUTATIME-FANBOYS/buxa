import type { Pool } from 'pg';

/** What one purge run removed: tasks (with their subtasks and comments) and columns deleted more than the retention ago. */
export interface PurgeCounts {
  tasksPurged: number;
  columnsPurged: number;
}

/**
 * Removes the staff board rows that were soft-deleted more than `retentionDays` ago (30 by default, the restore window). It calls the
 * database function purge_deleted_board_rows (migration 0005), which runs for every camp at once, so it is not scoped by a request's
 * camp or user. A scheduled job calls this; it is safe to run twice, because a second run finds nothing past the retention.
 */
export async function purgeDeletedBoardRows(pool: Pool, retentionDays = 30): Promise<PurgeCounts> {
  const { rows } = await pool.query<{ tasks_purged: number; columns_purged: number }>(
    `SELECT tasks_purged, columns_purged FROM purge_deleted_board_rows($1::interval)`,
    [`${retentionDays} days`],
  );

  return { tasksPurged: rows[0].tasks_purged, columnsPurged: rows[0].columns_purged };
}
