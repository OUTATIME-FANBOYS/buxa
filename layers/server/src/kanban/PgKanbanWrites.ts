import type { PoolClient } from 'pg';
import type { Actor } from '@buxa/domain';
import {
  datesInOrder,
  DUE_BEFORE_START,
  type BoardInput,
  type ColumnInput,
  type ColumnPatch,
  type CommentInput,
  type SubtaskInput,
  type TaskCreateInput,
  type TaskUpdateInput,
} from '@buxa/contracts';
import {
  BoardNotFoundError,
  ColumnNotFoundError,
  KanbanValidationError,
  SubtaskNotFoundError,
  TaskNotFoundError,
  TaskVersionConflictError,
} from './errors';
import { readBoard, readTask } from './PgKanbanReads';
import { DEFAULT_COLUMNS, describeTaskChanges, positionFor, type ActivityLine, type TaskFields } from './rules';

/*
 * Writes for the staff board. Each function runs inside the caller's withOrg transaction (row-level security applies) and writes its
 * activity line in that same transaction. A missing or invisible row is reported with the domain error, after nothing is written.
 */

interface ColumnRecord {
  id: string;
  board_id: string;
  name: string;
  kind: 'open' | 'active' | 'done';
  position: number;
}

interface TaskRecord {
  id: string;
  version: number;
  board_id: string;
  column_id: string;
  title: string;
  description: string;
  priority: TaskFields['priority'];
  assignee_id: string | null;
  start: string | null;
  due: string | null;
  position: number;
  archived: boolean;
  completed_at: Date | null;
}

/** The task a line is about. A deleted task has no id any more; its line keeps the title it had. */
export interface ActivityTask {
  taskId: string | null;
  taskTitle: string | null;
}

const NO_TASK: ActivityTask = { taskId: null, taskTitle: null };

/** Writes one activity line in the caller's transaction. Board-level lines (a column, a board) pass no task. */
export async function logActivity(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  line: ActivityLine,
  task: ActivityTask = NO_TASK,
): Promise<void> {
  await db.query(
    `INSERT INTO board_activity (org_id, board_id, task_id, task_title, actor_id, verb, detail, at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp())`,
    [actor.orgId, boardId, task.taskId, task.taskTitle, actor.userId, line.verb, line.detail],
  );
}

export async function insertBoard(db: PoolClient, actor: Actor, input: BoardInput): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO boards (org_id, name, description, deadline) VALUES ($1, $2, $3, $4) RETURNING id`,
    [actor.orgId, input.name, input.description, input.deadline],
  );
  const boardId = rows[0].id;
  await db.query(
    `INSERT INTO board_columns (org_id, board_id, name, kind, position)
     SELECT $1, $2, d.name, d.kind, d.position FROM unnest($3::text[], $4::text[], $5::int[]) AS d(name, kind, position)`,
    [
      actor.orgId,
      boardId,
      DEFAULT_COLUMNS.map(c => c.name),
      DEFAULT_COLUMNS.map(c => c.kind),
      DEFAULT_COLUMNS.map((_c, i) => i + 1),
    ],
  );
  await logActivity(db, actor, boardId, { verb: 'created board', detail: input.name });

  return boardId;
}

export async function insertColumn(db: PoolClient, actor: Actor, boardId: string, input: ColumnInput): Promise<string> {
  if (!(await readBoard(db, boardId))) {
    throw new BoardNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO board_columns (org_id, board_id, name, kind, position)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), 0) + 1 FROM board_columns WHERE board_id = $2))
     RETURNING id`,
    [actor.orgId, boardId, input.name, input.kind],
  );
  await logActivity(db, actor, boardId, { verb: 'added column', detail: input.name });

  return rows[0].id;
}

export async function updateColumnRow(
  db: PoolClient,
  actor: Actor,
  columnId: string,
  patch: ColumnPatch,
): Promise<void> {
  const column = await requireColumn(db, columnId);
  const name = patch.name ?? column.name;
  const kind = patch.kind ?? column.kind;
  await db.query(`UPDATE board_columns SET name = $2, kind = $3 WHERE id = $1`, [columnId, name, kind]);
  if (kind !== column.kind) {
    await db.query(
      `UPDATE tasks SET completed_at = CASE WHEN $2 = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
              version = version + 1
        WHERE column_id = $1`,
      [columnId, kind],
    );
  }
  if (name !== column.name) {
    await logActivity(db, actor, column.board_id, { verb: 'renamed column', detail: `from “${column.name}”` });
  }
  if (kind !== column.kind) {
    await logActivity(db, actor, column.board_id, { verb: 'changed the kind of column', detail: `${name}, ${kind}` });
  }
}

export async function deleteColumnRow(
  db: PoolClient,
  actor: Actor,
  columnId: string,
  moveToColumnId: string,
): Promise<void> {
  const column = await requireColumn(db, columnId);
  if (moveToColumnId === columnId) {
    throw new KanbanValidationError('Move the tasks to a different column.');
  }
  const target = await requireColumn(db, moveToColumnId);
  if (target.board_id !== column.board_id) {
    throw new ColumnNotFoundError();
  }
  // Tasks keep their order: they are appended to the target in their current order, and done rules follow the target's kind.
  await db.query(
    `UPDATE tasks t SET column_id = $2,
            position = base.max_position + m.rn,
            completed_at = CASE WHEN $3 = 'done' THEN COALESCE(t.completed_at, now()) ELSE NULL END,
            version = t.version + 1
       FROM (SELECT id, row_number() OVER (ORDER BY position) AS rn FROM tasks WHERE column_id = $1) m,
            (SELECT COALESCE(MAX(position), 0) AS max_position FROM tasks WHERE column_id = $2) base
      WHERE t.id = m.id`,
    [columnId, target.id, target.kind],
  );
  await db.query(`DELETE FROM board_columns WHERE id = $1`, [columnId]);
  await logActivity(db, actor, column.board_id, {
    verb: 'deleted column',
    detail: `${column.name}, tasks moved to ${target.name}`,
  });
}

export async function insertTask(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  input: TaskCreateInput,
): Promise<string> {
  if (!(await readBoard(db, boardId))) {
    throw new BoardNotFoundError();
  }
  const column = await requireColumn(db, input.columnId);
  if (column.board_id !== boardId) {
    throw new ColumnNotFoundError();
  }
  await assertCampMember(db, actor, input.assigneeId);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO tasks (org_id, board_id, column_id, title, description, priority, assignee_id, start_on, due_on,
                        position, archived, completed_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
             (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE column_id = $3), false,
             CASE WHEN $10 = 'done' THEN now() ELSE NULL END, $11)
     RETURNING id`,
    [
      actor.orgId,
      boardId,
      column.id,
      input.title,
      input.description,
      input.priority,
      input.assigneeId,
      input.start,
      input.due,
      column.kind,
      actor.userId,
    ],
  );
  await logActivity(
    db,
    actor,
    boardId,
    { verb: 'created', detail: `in ${column.name}` },
    { taskId: rows[0].id, taskTitle: input.title },
  );

  return rows[0].id;
}

/**
 * Changes a task. The row is locked first, so two edits to one task run one after the other, and the version is checked against the
 * locked row: a stale `expectedVersion` throws TaskVersionConflictError before anything is written. A column change or a
 * `beforeTaskId` places the task; the activity lines are those of describeTaskChanges. A saved change adds 1 to the version in the
 * same statement; a change with no new value writes nothing and keeps the version.
 */
export async function updateTaskRow(
  db: PoolClient,
  actor: Actor,
  taskId: string,
  patch: TaskUpdateInput,
): Promise<void> {
  const task = await requireTask(db, taskId);
  if (task.version !== patch.expectedVersion) {
    throw new TaskVersionConflictError(task.version, await readTask(db, taskId));
  }
  const current = await requireColumn(db, task.column_id);
  const target = await requireColumn(db, patch.columnId ?? task.column_id);
  if (target.board_id !== task.board_id) {
    throw new ColumnNotFoundError();
  }
  await assertCampMember(db, actor, patch.assigneeId);
  const start = patch.start !== undefined ? patch.start : task.start;
  const due = patch.due !== undefined ? patch.due : task.due;
  if (!datesInOrder(start, due)) {
    throw new KanbanValidationError(DUE_BEFORE_START);
  }

  const reordering = patch.beforeTaskId !== undefined;
  const moving = target.id !== task.column_id;
  let position = task.position;
  if (moving || reordering) {
    const siblings = (
      await db.query<{ id: string; position: number }>(
        `SELECT id, position FROM tasks WHERE column_id = $1 AND id <> $2`,
        [target.id, taskId],
      )
    ).rows;
    const placed = positionFor(siblings, patch.beforeTaskId ?? null);
    if (placed === undefined) {
      throw new TaskNotFoundError();
    }
    position = placed;
  }
  const before: TaskFields = fieldsOf(task, current.name, current.id);
  const after: TaskFields = {
    ...before,
    title: patch.title ?? task.title,
    description: patch.description ?? task.description,
    priority: patch.priority ?? task.priority,
    assigneeId: patch.assigneeId !== undefined ? patch.assigneeId : task.assignee_id,
    start,
    due,
    archived: patch.archived ?? task.archived,
    columnId: target.id,
    columnName: target.name,
  };
  const lines = describeTaskChanges(before, after, reordering);
  if (lines.length === 0) {
    return;
  }
  await db.query(
    `UPDATE tasks SET title = $2, description = $3, priority = $4, assignee_id = $5, start_on = $6, due_on = $7,
            archived = $8, column_id = $9, position = $10,
            completed_at = CASE WHEN $11 = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
            version = version + 1
      WHERE id = $1`,
    [
      taskId,
      after.title,
      after.description,
      after.priority,
      after.assigneeId,
      start,
      due,
      after.archived,
      target.id,
      position,
      target.kind,
    ],
  );
  for (const line of lines) {
    await logActivity(db, actor, task.board_id, line, { taskId, taskTitle: after.title });
  }
}

export async function deleteTaskRow(db: PoolClient, actor: Actor, taskId: string): Promise<void> {
  const task = await requireTask(db, taskId);
  const { rowCount } = await db.query(`DELETE FROM tasks WHERE id = $1`, [taskId]);
  if (rowCount !== 1) {
    // Row-level security hides the task from a role that may not delete it (tasks:delete is admin and up).
    throw new TaskNotFoundError();
  }
  await logActivity(db, actor, task.board_id, { verb: 'deleted', detail: '' }, { taskId: null, taskTitle: task.title });
}

export async function insertComment(
  db: PoolClient,
  actor: Actor,
  taskId: string,
  input: CommentInput,
): Promise<string> {
  const task = await requireTask(db, taskId);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO task_comments (org_id, task_id, author_id, body) VALUES ($1, $2, $3, $4) RETURNING id`,
    [actor.orgId, taskId, actor.userId, input.body],
  );
  await logActivity(db, actor, task.board_id, { verb: 'commented on', detail: '' }, { taskId, taskTitle: task.title });

  return rows[0].id;
}

export async function insertSubtask(
  db: PoolClient,
  actor: Actor,
  taskId: string,
  input: SubtaskInput,
): Promise<string> {
  const task = await requireTask(db, taskId);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO subtasks (org_id, task_id, title) VALUES ($1, $2, $3) RETURNING id`,
    [actor.orgId, taskId, input.title],
  );
  await logActivity(
    db,
    actor,
    task.board_id,
    { verb: 'added a subtask to', detail: `“${input.title}”` },
    { taskId, taskTitle: task.title },
  );

  return rows[0].id;
}

export async function toggleSubtaskRow(
  db: PoolClient,
  actor: Actor,
  taskId: string,
  subtaskId: string,
): Promise<{ id: string; title: string; done: boolean }> {
  const task = await requireTask(db, taskId);
  const found = (
    await db.query<{ id: string; title: string; done: boolean }>(
      `SELECT id, title, done FROM subtasks WHERE id = $1 AND task_id = $2 FOR UPDATE`,
      [subtaskId, taskId],
    )
  ).rows[0];
  if (!found) {
    throw new SubtaskNotFoundError();
  }
  const { rows } = await db.query<{ done: boolean }>(
    `UPDATE subtasks SET done = NOT done WHERE id = $1 RETURNING done`,
    [subtaskId],
  );
  const done = rows[0].done;
  await logActivity(
    db,
    actor,
    task.board_id,
    { verb: done ? 'checked off a subtask on' : 'unchecked a subtask on', detail: `“${found.title}”` },
    { taskId, taskTitle: task.title },
  );

  return { id: found.id, title: found.title, done };
}

/** Reads a column the user can see. No lock: a staff role may add tasks but cannot update columns, so it must not lock them. */
async function requireColumn(db: PoolClient, columnId: string): Promise<ColumnRecord> {
  const row = (
    await db.query<ColumnRecord>(`SELECT id, board_id, name, kind, position FROM board_columns WHERE id = $1`, [
      columnId,
    ])
  ).rows[0];
  if (!row) {
    throw new ColumnNotFoundError();
  }

  return row;
}

async function requireTask(db: PoolClient, taskId: string): Promise<TaskRecord & { title: string }> {
  const row = (
    await db.query<TaskRecord & { title: string }>(
      `SELECT id, version, board_id, column_id, title, description, priority, assignee_id,
              to_char(start_on, 'YYYY-MM-DD') AS start, to_char(due_on, 'YYYY-MM-DD') AS due,
              position, archived, completed_at
         FROM tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    )
  ).rows[0];
  if (!row) {
    throw new TaskNotFoundError();
  }

  return row;
}

/** An assignee or comment author must be a member of the camp. The check reads org_members, which the foreign key also enforces. */
async function assertCampMember(db: PoolClient, actor: Actor, userId: string | null | undefined): Promise<void> {
  if (!userId) {
    return;
  }
  const { rowCount } = await db.query(`SELECT 1 FROM org_members WHERE org_id = $1 AND user_id = $2`, [
    actor.orgId,
    userId,
  ]);
  if (rowCount !== 1) {
    throw new KanbanValidationError('Choose a member of this camp.');
  }
}

function fieldsOf(task: TaskRecord & { title: string }, columnName: string, columnId: string): TaskFields {
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    assigneeId: task.assignee_id,
    start: task.start,
    due: task.due,
    archived: task.archived,
    columnId,
    columnName,
  };
}
