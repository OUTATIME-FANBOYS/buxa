import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Actor } from '@buxa/domain';
import {
  datesInOrder,
  DUE_BEFORE_START,
  type Board,
  type BoardDeleteInput,
  type BoardInput,
  type BoardUpdateInput,
  type Column,
  type ColumnInput,
  type ColumnMoveInput,
  type ColumnUpdateInput,
  type CommentInput,
  type DeleteColumnInput,
  type SubtaskInput,
  type TaskCreateInput,
  type TaskUpdateInput,
} from '@buxa/contracts';
import {
  BoardNotFoundError,
  BoardVersionConflictError,
  ColumnNotFoundError,
  ColumnVersionConflictError,
  KanbanValidationError,
  SubtaskNotFoundError,
  TaskNotFoundError,
  TaskVersionConflictError,
} from './errors';
import { readBoard, readColumn, readTask } from './PgKanbanReads';
import {
  columnOrderAfterMove,
  DEFAULT_COLUMNS,
  describeTaskChanges,
  EXPIRED_RESTORE,
  isRestoreExpired,
  placeInColumn,
  type ActivityLine,
  type TaskFields,
} from './rules';

/*
 * Writes for the staff board. Each function runs inside the caller's withOrg transaction (row-level security applies) and writes its
 * activity line in that same transaction. A missing or invisible row is reported with the domain error, after nothing is written.
 *
 * Concurrency. A version is checked against a row that this transaction has locked (FOR UPDATE), so two saves from one version cannot
 * both pass. Positions in a column are placed under a per-column advisory lock, so two tasks dropped into one gap are placed one after
 * the other and cannot both take the midpoint. The lock is taken by key, not by row, because a staff role may move tasks but has no
 * update right on the column row.
 */

interface ColumnRecord {
  id: string;
  version: number;
  project_id: string;
  name: string;
  kind: Column['kind'];
  position: number;
}

interface TaskRecord {
  id: string;
  version: number;
  project_id: string;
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

/** The task a line is about. A deleted task keeps its id (its row is kept); its line keeps the title it had. */
interface ActivityTask {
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
    `INSERT INTO project_activity (org_id, project_id, task_id, task_title, actor_id, verb, detail, at, column_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp(), $8)`,
    [actor.orgId, boardId, task.taskId, task.taskTitle, actor.userId, line.verb, line.detail, line.columnId ?? null],
  );
}

export async function insertBoard(db: PoolClient, actor: Actor, input: BoardInput): Promise<string> {
  // The id is made here, not returned by the insert. A RETURNING clause re-checks the new row against the SELECT policy, and that
  // policy calls can_see_project, which reads boards inside the same statement and cannot see the row being inserted.
  const boardId = randomUUID();
  await db.query(
    `INSERT INTO projects (id, org_id, name, description, deadline, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
    [boardId, actor.orgId, input.name, input.description, input.deadline, actor.userId],
  );
  // The creator's membership row comes first: an owner sees (and so may write to) the board only as a member, and the columns and the
  // activity line below need that. The database lets this one row through before the board has any member (is_project_creator).
  await db.query(
    `INSERT INTO project_members (org_id, project_id, person_id, role, added_by) VALUES ($1, $2, $3, 'creator', $3)`,
    [actor.orgId, boardId, actor.userId],
  );
  await db.query(
    `INSERT INTO project_columns (org_id, project_id, name, kind, position)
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

/**
 * Changes a board's own fields. The board row is locked, so the version is checked against the stored row. A change that alters no
 * value writes nothing and keeps the version.
 */
export async function updateBoardRow(
  db: PoolClient,
  actor: Actor,
  boardId: string,
  patch: BoardUpdateInput,
): Promise<void> {
  const row = await lockBoardRow(db, boardId);
  if (row.version !== patch.expectedVersion) {
    throw new BoardVersionConflictError(row.version, await requireBoardView(db, boardId));
  }
  const name = patch.name ?? row.name;
  const description = patch.description ?? row.description;
  const deadline = patch.deadline !== undefined ? patch.deadline : row.deadline;
  const lines: ActivityLine[] = [];
  if (name !== row.name) {
    lines.push({ verb: 'renamed board', detail: `from “${row.name}”` });
  }
  if (description !== row.description) {
    lines.push({ verb: 'edited the description of board', detail: '' });
  }
  if (deadline !== row.deadline) {
    lines.push({ verb: 'changed the deadline of board', detail: deadline ?? 'none' });
  }
  if (lines.length === 0) {
    return;
  }
  await db.query(
    `UPDATE projects SET name = $2, description = $3, deadline = $4, version = version + 1 WHERE id = $1`,
    [boardId, name, description, deadline],
  );
  for (const line of lines) {
    await logActivity(db, actor, boardId, line);
  }
}

/**
 * Removes a board with its columns, tasks and activity (the foreign keys cascade). The version is checked against the locked row first.
 */
export async function deleteBoardRow(db: PoolClient, boardId: string, input: BoardDeleteInput): Promise<void> {
  const row = await lockBoardRow(db, boardId);
  if (row.version !== input.expectedVersion) {
    throw new BoardVersionConflictError(row.version, await requireBoardView(db, boardId));
  }
  const { rowCount } = await db.query(`DELETE FROM projects WHERE id = $1`, [boardId]);
  if (rowCount !== 1) {
    throw new BoardNotFoundError();
  }
}

export async function insertColumn(db: PoolClient, actor: Actor, boardId: string, input: ColumnInput): Promise<string> {
  if (!(await readBoard(db, boardId))) {
    throw new BoardNotFoundError();
  }
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO project_columns (org_id, project_id, name, kind, position)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), 0) + 1 FROM project_columns WHERE project_id = $2))
     RETURNING id`,
    [actor.orgId, boardId, input.name, input.kind],
  );
  await logActivity(db, actor, boardId, { verb: 'added column', detail: input.name, columnId: rows[0].id });

  return rows[0].id;
}

/**
 * Changes a column. The version is checked against the locked row. A kind change re-applies the done rule to the tasks in the column,
 * and each of those tasks' versions rises too.
 */
export async function updateColumnRow(
  db: PoolClient,
  actor: Actor,
  columnId: string,
  patch: ColumnUpdateInput,
): Promise<void> {
  const column = await requireColumn(db, columnId, { lock: true });
  if (column.version !== patch.expectedVersion) {
    throw new ColumnVersionConflictError(column.version, await requireColumnView(db, columnId));
  }
  const name = patch.name ?? column.name;
  const kind = patch.kind ?? column.kind;
  if (name === column.name && kind === column.kind) {
    return;
  }
  await db.query(`UPDATE project_columns SET name = $2, kind = $3, version = version + 1 WHERE id = $1`, [
    columnId,
    name,
    kind,
  ]);
  if (kind !== column.kind) {
    await db.query(
      `UPDATE tasks SET completed_at = CASE WHEN $2 = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
              version = version + 1
        WHERE column_id = $1`,
      [columnId, kind],
    );
  }
  if (name !== column.name) {
    await logActivity(db, actor, column.project_id, {
      verb: 'renamed column',
      detail: `from “${column.name}”`,
      columnId,
    });
  }
  if (kind !== column.kind) {
    await logActivity(db, actor, column.project_id, {
      verb: 'changed the kind of column',
      detail: `${name}, ${kind}`,
      columnId,
    });
  }
}

/**
 * Places a column before another column of its board (last when none is named). The board row is locked first so two moves on one
 * board run one after the other. A move that changes no order writes nothing.
 */
export async function moveColumnRow(
  db: PoolClient,
  actor: Actor,
  columnId: string,
  input: ColumnMoveInput,
): Promise<void> {
  const boardId = (await requireColumn(db, columnId)).project_id;
  await lockBoardRow(db, boardId);
  const column = await requireColumn(db, columnId, { lock: true });
  if (column.version !== input.expectedVersion) {
    throw new ColumnVersionConflictError(column.version, await requireColumnView(db, columnId));
  }
  const beforeColumnId = input.beforeColumnId ?? null;
  if (beforeColumnId === columnId) {
    throw new KanbanValidationError('Place the column somewhere else.');
  }
  if (beforeColumnId !== null) {
    const target = await requireColumn(db, beforeColumnId);
    if (target.project_id !== column.project_id) {
      throw new ColumnNotFoundError();
    }
  }
  const order = (
    await db.query<{ id: string }>(
      `SELECT id FROM project_columns WHERE project_id = $1 AND deleted_at IS NULL ORDER BY position, id`,
      [column.project_id],
    )
  ).rows.map(r => r.id);
  const next = columnOrderAfterMove(order, columnId, beforeColumnId);
  if (next.every((id, i) => id === order[i])) {
    return;
  }
  for (const [i, id] of next.entries()) {
    await db.query(`UPDATE project_columns SET position = $2 WHERE id = $1 AND position <> $2`, [id, i + 1]);
  }
  await db.query(`UPDATE project_columns SET version = version + 1 WHERE id = $1`, [columnId]);
  await logActivity(db, actor, column.project_id, { verb: 'moved column', detail: column.name, columnId });
}

/**
 * Soft-deletes a column: its tasks (live and deleted) move to the target column, which must be live and on the same board, and the
 * column row keeps deleted_at. The version is checked against the locked row first.
 */
export async function deleteColumnRow(
  db: PoolClient,
  actor: Actor,
  columnId: string,
  input: DeleteColumnInput,
): Promise<void> {
  const column = await requireColumn(db, columnId, { lock: true });
  if (column.version !== input.expectedVersion) {
    throw new ColumnVersionConflictError(column.version, await requireColumnView(db, columnId));
  }
  if (input.moveToColumnId === columnId) {
    throw new KanbanValidationError('Move the tasks to a different column.');
  }
  const target = await requireColumn(db, input.moveToColumnId);
  if (target.project_id !== column.project_id) {
    throw new ColumnNotFoundError();
  }
  await lockColumnPlacement(db, target.id);
  // Tasks keep their order: they are appended to the target in their current order, and done rules follow the target's kind.
  await db.query(
    `UPDATE tasks t SET column_id = $2,
            position = base.max_position + m.rn,
            completed_at = CASE WHEN $3 = 'done' THEN COALESCE(t.completed_at, now()) ELSE NULL END,
            version = t.version + 1
       FROM (SELECT id, row_number() OVER (ORDER BY position, id) AS rn FROM tasks WHERE column_id = $1) m,
            (SELECT COALESCE(MAX(position), 0) AS max_position FROM tasks WHERE column_id = $2) base
      WHERE t.id = m.id`,
    [columnId, target.id, target.kind],
  );
  await db.query(`UPDATE project_columns SET deleted_at = now(), version = version + 1 WHERE id = $1`, [columnId]);
  await logActivity(db, actor, column.project_id, {
    verb: 'deleted column',
    detail: `${column.name}, tasks moved to ${target.name}`,
    columnId,
  });
}

/** Brings a soft-deleted column back to the end of its board. Refused after the restore window. */
export async function restoreColumnRow(db: PoolClient, actor: Actor, columnId: string): Promise<void> {
  const row = (
    await db.query<{ project_id: string; name: string; deleted_at: Date }>(
      `SELECT project_id, name, deleted_at FROM project_columns WHERE id = $1 AND deleted_at IS NOT NULL FOR UPDATE`,
      [columnId],
    )
  ).rows[0];
  if (!row) {
    throw new ColumnNotFoundError();
  }
  if (isRestoreExpired(row.deleted_at.toISOString())) {
    throw new KanbanValidationError(EXPIRED_RESTORE);
  }
  await db.query(
    `UPDATE project_columns
        SET deleted_at = NULL, version = version + 1,
            position = (SELECT COALESCE(MAX(position), 0) + 1 FROM project_columns WHERE project_id = $2)
      WHERE id = $1`,
    [columnId, row.project_id],
  );
  await logActivity(db, actor, row.project_id, { verb: 'restored column', detail: row.name, columnId });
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
  if (column.project_id !== boardId) {
    throw new ColumnNotFoundError();
  }
  await assertCampMember(db, actor, input.assigneeId);
  await lockColumnPlacement(db, column.id);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO tasks (org_id, project_id, column_id, title, description, priority, assignee_id, start_on, due_on,
                        position, archived, completed_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
             (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE column_id = $3 AND deleted_at IS NULL), false,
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
    { verb: 'created', detail: `in ${column.name}`, columnId: column.id },
    { taskId: rows[0].id, taskTitle: input.title },
  );

  return rows[0].id;
}

/**
 * Changes a task. The row is locked first, so two edits to one task run one after the other, and the version is checked against the
 * locked row: a stale `expectedVersion` throws TaskVersionConflictError before anything is written. A column change or a
 * `beforeTaskId` places the task under the target column's placement lock; when the gap there is too small the column is renumbered
 * in the same transaction (see placeInColumn). The activity lines are those of describeTaskChanges. A saved change adds 1 to the version
 * in the same statement; a change with no new value writes nothing and keeps the version.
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
  if (target.project_id !== task.project_id) {
    throw new ColumnNotFoundError();
  }
  // An unchanged assignee is not a new assignment: a finished task keeps someone who has since been removed.
  await assertCampMember(db, actor, patch.assigneeId === task.assignee_id ? undefined : patch.assigneeId);
  const start = patch.start !== undefined ? patch.start : task.start;
  const due = patch.due !== undefined ? patch.due : task.due;
  if (!datesInOrder(start, due)) {
    throw new KanbanValidationError(DUE_BEFORE_START);
  }

  const reordering = patch.beforeTaskId !== undefined;
  const moving = target.id !== task.column_id;
  let position = task.position;
  if (moving || reordering) {
    await lockColumnPlacement(db, target.id);
    const siblings = (
      await db.query<{ id: string; position: number }>(
        `SELECT id, position FROM tasks WHERE column_id = $1 AND id <> $2 AND deleted_at IS NULL`,
        [target.id, taskId],
      )
    ).rows;
    const placed = placeInColumn(siblings, patch.beforeTaskId ?? null);
    if (placed === undefined) {
      throw new TaskNotFoundError();
    }
    position = placed.position;
    for (const [id, pos] of placed.reassign) {
      await db.query(`UPDATE tasks SET position = $2 WHERE id = $1`, [id, pos]);
    }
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
    await logActivity(db, actor, task.project_id, line, { taskId, taskTitle: after.title });
  }
}

/**
 * Soft-deletes a task: deleted_at is set and the version rises, the row (with its subtasks and comments) stays. The activity line keeps
 * the task id and title. Staff may not do this: the soft-delete trigger refuses a change of deleted_at unless the role is admin or owner.
 */
export async function deleteTaskRow(db: PoolClient, actor: Actor, taskId: string): Promise<void> {
  const task = await requireTask(db, taskId);
  await db.query(`UPDATE tasks SET deleted_at = now(), version = version + 1 WHERE id = $1`, [taskId]);
  await logActivity(db, actor, task.project_id, { verb: 'deleted', detail: '' }, { taskId, taskTitle: task.title });
}

/**
 * Brings a soft-deleted task back to the end of its column. Refused after the restore window, and when its column is itself deleted
 * (the column must be restored first). The column's placement lock is taken, so the task lands after every task placed before it.
 */
export async function restoreTaskRow(db: PoolClient, actor: Actor, taskId: string): Promise<void> {
  const row = (
    await db.query<{ project_id: string; column_id: string; title: string; deleted_at: Date }>(
      `SELECT project_id, column_id, title, deleted_at FROM tasks WHERE id = $1 AND deleted_at IS NOT NULL FOR UPDATE`,
      [taskId],
    )
  ).rows[0];
  if (!row) {
    throw new TaskNotFoundError();
  }
  if (isRestoreExpired(row.deleted_at.toISOString())) {
    throw new KanbanValidationError(EXPIRED_RESTORE);
  }
  const column = await readColumn(db, row.column_id);
  if (!column) {
    throw new KanbanValidationError('Restore its column first.');
  }
  await lockColumnPlacement(db, column.id);
  const siblings = (
    await db.query<{ id: string; position: number }>(
      `SELECT id, position FROM tasks WHERE column_id = $1 AND deleted_at IS NULL`,
      [column.id],
    )
  ).rows;
  const placed = placeInColumn(siblings, null);
  await db.query(`UPDATE tasks SET deleted_at = NULL, position = $2, version = version + 1 WHERE id = $1`, [
    taskId,
    placed?.position ?? 1,
  ]);
  await logActivity(db, actor, row.project_id, { verb: 'restored task', detail: '' }, { taskId, taskTitle: row.title });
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
  await logActivity(
    db,
    actor,
    task.project_id,
    { verb: 'commented on', detail: '' },
    { taskId, taskTitle: task.title },
  );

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
    task.project_id,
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
    task.project_id,
    { verb: done ? 'checked off a subtask on' : 'unchecked a subtask on', detail: `“${found.title}”` },
    { taskId, taskTitle: task.title },
  );

  return { id: found.id, title: found.title, done };
}

/**
 * Takes the placement lock of a column for the rest of the transaction. Two transactions placing tasks in one column queue here, so the
 * second reads the first one's positions. Keyed by the column id, so it works for any role (no update right on the column is needed).
 */
async function lockColumnPlacement(db: PoolClient, columnId: string): Promise<void> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`kanban-column-placement:${columnId}`]);
}

/** Locks a board row for the rest of the transaction (admins only, through the board update policy) and returns its version fields. */
async function lockBoardRow(
  db: PoolClient,
  boardId: string,
): Promise<{ version: number; name: string; description: string; deadline: string | null }> {
  const row = (
    await db.query<{ version: number; name: string; description: string; deadline: string | null }>(
      `SELECT version, name, description, to_char(deadline, 'YYYY-MM-DD') AS deadline FROM projects WHERE id = $1 FOR UPDATE`,
      [boardId],
    )
  ).rows[0];
  if (!row) {
    throw new BoardNotFoundError();
  }

  return row;
}

async function requireBoardView(db: PoolClient, boardId: string): Promise<Board> {
  const board = await readBoard(db, boardId);
  if (!board) {
    throw new BoardNotFoundError();
  }

  return board;
}

async function requireColumnView(db: PoolClient, columnId: string): Promise<Column> {
  const column = await readColumn(db, columnId);
  if (!column) {
    throw new ColumnNotFoundError();
  }

  return column;
}

/**
 * Reads a live column the user can see. With `lock`, the row is locked for the rest of the transaction (the version check and the write
 * then see the same row); only admins hold the update right on columns, so the lock is taken only by column changes.
 */
async function requireColumn(
  db: PoolClient,
  columnId: string,
  options: { lock?: boolean } = {},
): Promise<ColumnRecord> {
  const row = (
    await db.query<ColumnRecord>(
      `SELECT id, version, project_id, name, kind, position FROM project_columns WHERE id = $1 AND deleted_at IS NULL${
        options.lock ? ' FOR UPDATE' : ''
      }`,
      [columnId],
    )
  ).rows[0];
  if (!row) {
    throw new ColumnNotFoundError();
  }

  return row;
}

/** Reads a live task for an edit, with its row locked. Soft-deleted tasks read as missing. */
async function requireTask(db: PoolClient, taskId: string): Promise<TaskRecord & { title: string }> {
  const row = (
    await db.query<TaskRecord & { title: string }>(
      `SELECT id, version, project_id, column_id, title, description, priority, assignee_id,
              to_char(start_on, 'YYYY-MM-DD') AS start, to_char(due_on, 'YYYY-MM-DD') AS due,
              position, archived, completed_at
         FROM tasks WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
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
  const { rowCount } = await db.query(
    `SELECT 1 FROM org_members WHERE org_id = $1 AND user_id = $2 AND removed_at IS NULL`,
    [actor.orgId, userId],
  );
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
