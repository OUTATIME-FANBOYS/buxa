import type { Pool, PoolClient } from 'pg';
import { withOrg } from '@buxa/db';
import type { Actor, ProjectSummaryBody, SummaryInput } from '@buxa/domain';
import { recordAudit } from '../shared/audit/recordAudit';
import type { NewProjectSummary, ProjectSummaryRepository, StoredProjectSummary } from './ProjectSummaryRepository';

/*
 * Postgres adapter for project summaries. Each call runs in withOrg, so row-level security limits it to the projects the person can
 * see (migration 0026, which is the board's own visibility).
 *
 * PRIVACY: readInput is the only read the summary agent makes. Its SELECTs name the title, column name, due day, finished flag and
 * activity line fields and nothing else: no description, comment, subtask, mention, registration or child detail. The fields are the
 * columns of SummaryInput (libs/domain/src/summary/input.ts). A test checks the SQL and the returned keys (libs/db/test).
 */

interface ProjectRow {
  name: string;
  today: string;
  timezone: string;
}
interface ColumnNameRow {
  name: string;
}
interface TaskInputRow {
  title: string;
  column_name: string;
  due_on: string | null;
  done: boolean;
  column_since: string;
}
interface MoveInputRow {
  moved_on: string;
  task_title: string | null;
  to_column: string;
}
interface SummaryRow {
  id: string;
  project_id: string;
  agent_key: string;
  generated_at: Date;
  generated_by: string | null;
  body: ProjectSummaryBody;
}

/** The moves the summary reads: the last seven camp days at most, so the activity query stays small. */
const MOVE_LOOKBACK_DAYS = 6;
const MOVE_LIMIT = 500;

const SUMMARY_COLUMNS = 'id, project_id, agent_key, generated_at, generated_by, body';

const toStored = (row: SummaryRow): StoredProjectSummary => ({
  id: row.id,
  projectId: row.project_id,
  agentKey: row.agent_key,
  generatedAt: row.generated_at.toISOString(),
  generatedBy: row.generated_by,
  body: row.body,
});

/** Reads the summary input in the caller's transaction. Null when the project is not visible (or not in this camp). */
async function readInputRows(db: PoolClient, projectId: string): Promise<SummaryInput | null> {
  const project = (
    await db.query<ProjectRow>(
      `SELECT b.name,
              to_char((now() AT TIME ZONE o.timezone)::date, 'YYYY-MM-DD') AS today,
              o.timezone
         FROM boards b
         JOIN orgs o ON o.id = b.org_id
        WHERE b.id = $1 AND public.can_see_project(b.id)`,
      [projectId],
    )
  ).rows[0];
  if (!project) {
    return null;
  }

  const columns = (
    await db.query<ColumnNameRow>(
      `SELECT name FROM board_columns WHERE board_id = $1 AND deleted_at IS NULL ORDER BY position, id`,
      [projectId],
    )
  ).rows;

  const tasks = (
    await db.query<TaskInputRow>(
      `SELECT t.title,
              c.name AS column_name,
              to_char(t.due_on, 'YYYY-MM-DD') AS due_on,
              (t.completed_at IS NOT NULL OR c.kind = 'done') AS done,
              COALESCE(
                (SELECT to_char((a.at AT TIME ZONE $2)::date, 'YYYY-MM-DD')
                   FROM board_activity a
                  WHERE a.board_id = t.board_id AND a.task_id = t.id AND a.verb = 'moved' AND a.column_id = t.column_id
                  ORDER BY a.at DESC
                  LIMIT 1),
                to_char((t.created_at AT TIME ZONE $2)::date, 'YYYY-MM-DD')
              ) AS column_since
         FROM tasks t
         JOIN board_columns c ON c.org_id = t.org_id AND c.id = t.column_id
        WHERE t.board_id = $1 AND t.archived = false AND t.deleted_at IS NULL
        ORDER BY t.position, t.id`,
      [projectId, project.timezone],
    )
  ).rows;

  const moves = (
    await db.query<MoveInputRow>(
      `SELECT to_char((a.at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS moved_on,
              a.task_title,
              COALESCE(c.name, regexp_replace(a.detail, '^to ', '')) AS to_column
         FROM board_activity a
         LEFT JOIN board_columns c ON c.org_id = a.org_id AND c.id = a.column_id
        WHERE a.board_id = $1
          AND a.verb = 'moved'
          AND (a.at AT TIME ZONE $2)::date >= ($3::date - ${MOVE_LOOKBACK_DAYS})
        ORDER BY a.at DESC
        LIMIT ${MOVE_LIMIT}`,
      [projectId, project.timezone, project.today],
    )
  ).rows;

  return {
    projectName: project.name,
    today: project.today,
    columns: columns.map(c => ({ name: c.name })),
    tasks: tasks.map(t => ({
      title: t.title,
      columnName: t.column_name,
      dueOn: t.due_on,
      done: t.done,
      columnSince: t.column_since,
    })),
    moves: moves.map(m => ({
      movedOn: m.moved_on,
      taskTitle: m.task_title ?? 'Removed task',
      toColumn: m.to_column,
    })),
  };
}

export class PgProjectSummaryRepository implements ProjectSummaryRepository {
  constructor(private readonly pool: Pool) {}

  readInput(actor: Actor, projectId: string): Promise<SummaryInput | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => readInputRows(db, projectId));
  }

  isVisible(actor: Actor, projectId: string): Promise<boolean> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<{ ok: boolean }>('SELECT public.can_see_project($1) AS ok', [projectId]);

      return rows[0]?.ok === true;
    });
  }

  store(actor: Actor, summary: NewProjectSummary): Promise<StoredProjectSummary | null> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      // The same visibility test as the board: a project the person cannot see is "not found", checked before any write.
      const visible = await db.query<{ ok: boolean }>('SELECT public.can_see_project($1) AS ok', [summary.projectId]);
      if (visible.rows[0]?.ok !== true) {
        return null;
      }
      const { rows } = await db.query<SummaryRow>(
        `INSERT INTO project_summaries (org_id, project_id, agent_key, generated_by, body)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         RETURNING ${SUMMARY_COLUMNS}`,
        [actor.orgId, summary.projectId, summary.agentKey, actor.userId, JSON.stringify(summary.body)],
      );
      const row = rows[0];
      if (!row) {
        return null;
      }
      await recordAudit(db, {
        actor,
        action: 'project.summary_generate',
        entity: 'project',
        entityId: summary.projectId,
        data: { summaryId: row.id, agentKey: summary.agentKey },
      });

      return toStored(row);
    });
  }

  list(actor: Actor, projectId: string, limit: number): Promise<StoredProjectSummary[]> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const { rows } = await db.query<SummaryRow>(
        `SELECT ${SUMMARY_COLUMNS}
           FROM project_summaries
          WHERE project_id = $1
          ORDER BY generated_at DESC, id DESC
          LIMIT $2`,
        [projectId, limit],
      );

      return rows.map(toStored);
    });
  }
}
