import type { PoolClient } from 'pg';
import type { Actor } from '@buxa/domain';

/**
 * Camper @-mentions on a task (table task_child_mentions, migration 0022). Row-level security lets members read them and staff and
 * above write them. The foreign keys keep a mention inside the camp: a task or person from another camp is refused by the database.
 */

export interface ChildMentionRow {
  taskId: string;
  personId: string;
  name: string;
}

export async function readChildMentions(db: PoolClient, boardId: string): Promise<ChildMentionRow[]> {
  const { rows } = await db.query<{ task_id: string; person_id: string; name: string }>(
    `SELECT m.task_id, m.person_id, btrim(p.given_name || ' ' || p.family_name) AS name
       FROM task_child_mentions m
       JOIN tasks t ON t.org_id = m.org_id AND t.id = m.task_id
       JOIN people p ON p.org_id = m.org_id AND p.id = m.person_id
      WHERE t.board_id = $1 AND t.deleted_at IS NULL
      ORDER BY m.created_at, m.person_id`,
    [boardId],
  );

  return rows.map(r => ({ taskId: r.task_id, personId: r.person_id, name: r.name }));
}

export async function addChildMention(db: PoolClient, actor: Actor, taskId: string, personId: string): Promise<void> {
  await db.query(
    `INSERT INTO task_child_mentions (org_id, task_id, person_id, created_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id, task_id, person_id) DO NOTHING`,
    [actor.orgId, taskId, personId, actor.userId],
  );
}

export async function removeChildMention(
  db: PoolClient,
  actor: Actor,
  taskId: string,
  personId: string,
): Promise<void> {
  await db.query(`DELETE FROM task_child_mentions WHERE org_id = $1 AND task_id = $2 AND person_id = $3`, [
    actor.orgId,
    taskId,
    personId,
  ]);
}
