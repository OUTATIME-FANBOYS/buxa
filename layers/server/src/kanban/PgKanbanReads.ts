import type { PoolClient } from 'pg';
import type { ActivityItem, Board, BoardChanges, CampPerson, Column, Comment, Subtask, Task } from '@buxa/contracts';
import { toIso } from '../people/pgRows';
import { TaskNotFoundError } from './errors';
import { ACTIVITY_LIMIT } from './rules';

/*
 * Reads for the staff board. Each query runs inside withOrg, so row-level security already limits it to the camp the user is a member
 * of; these functions do not add a camp filter of their own. Dates are cast to text in SQL, so node-pg does not turn them into Dates.
 */

interface BoardRow {
  id: string;
  version: number;
  name: string;
  description: string;
  deadline: string | null;
  created_at: Date;
}
interface ColumnRow {
  id: string;
  version: number;
  project_id: string;
  name: string;
  kind: Column['kind'];
}
interface TaskRow {
  id: string;
  version: number;
  project_id: string;
  column_id: string;
  title: string;
  description: string;
  priority: Task['priority'];
  assignee_id: string | null;
  start: string | null;
  due: string | null;
  archived: boolean;
  completed_at: Date | null;
  created_by: string | null;
  created_at: Date;
}
interface SubtaskRow {
  id: string;
  task_id: string;
  title: string;
  done: boolean;
}
interface CommentRow {
  id: string;
  task_id: string;
  author_id: string | null;
  body: string;
  created_at: Date;
}
interface ActivityRow {
  id: string;
  project_id: string;
  task_id: string | null;
  task_title: string | null;
  actor_id: string | null;
  verb: string;
  detail: string;
  at: Date;
}

const BOARD_COLUMNS = `id, version, name, description, to_char(deadline, 'YYYY-MM-DD') AS deadline, created_at`;
/** The live columns of a board, in order. A soft-deleted column is not read. */
const COLUMN_COLUMNS = `id, version, project_id, name, kind`;
const TASK_COLUMNS = `t.id, t.version, t.project_id, t.column_id, t.title, t.description, t.priority, t.assignee_id,
  to_char(t.start_on, 'YYYY-MM-DD') AS start, to_char(t.due_on, 'YYYY-MM-DD') AS due, t.archived,
  t.completed_at, t.created_by, t.created_at`;

/** The boards the user can see, oldest first, each with its columns in order. */
export async function readBoards(db: PoolClient): Promise<Board[]> {
  const boards = (await db.query<BoardRow>(`SELECT ${BOARD_COLUMNS} FROM projects ORDER BY created_at, id`)).rows;
  const columns = (
    await db.query<ColumnRow>(
      `SELECT ${COLUMN_COLUMNS} FROM project_columns WHERE deleted_at IS NULL ORDER BY project_id, position, id`,
    )
  ).rows;

  return boards.map(b =>
    boardOf(
      b,
      columns.filter(c => c.project_id === b.id),
    ),
  );
}

/** One board, or undefined when it is missing or not visible to the user. */
export async function readBoard(db: PoolClient, boardId: string): Promise<Board | undefined> {
  const board = (await db.query<BoardRow>(`SELECT ${BOARD_COLUMNS} FROM projects WHERE id = $1`, [boardId])).rows[0];
  if (!board) {
    return undefined;
  }
  const columns = (
    await db.query<ColumnRow>(
      `SELECT ${COLUMN_COLUMNS} FROM project_columns WHERE project_id = $1 AND deleted_at IS NULL ORDER BY position, id`,
      [boardId],
    )
  ).rows;

  return boardOf(board, columns);
}

/** One live column, or undefined when it is missing, soft-deleted or not visible to the user. */
export async function readColumn(db: PoolClient, columnId: string): Promise<Column | undefined> {
  const row = (
    await db.query<ColumnRow>(`SELECT ${COLUMN_COLUMNS} FROM project_columns WHERE id = $1 AND deleted_at IS NULL`, [
      columnId,
    ])
  ).rows[0];

  return row ? { id: row.id, version: row.version, name: row.name, kind: row.kind } : undefined;
}

/** The live tasks of a board, in column order then position (then id, so ties are stable), with their subtasks and comments. */
export async function readTasks(db: PoolClient, boardId: string): Promise<Task[]> {
  return loadTasks(db, `t.project_id = $1 AND t.deleted_at IS NULL`, [boardId], `c.position, t.position, t.id`);
}

/** One live task with its subtasks and comments. Throws TaskNotFoundError when it is missing, deleted or not visible. */
export async function readTask(db: PoolClient, taskId: string): Promise<Task> {
  const [task] = await loadTasks(db, `t.id = $1 AND t.deleted_at IS NULL`, [taskId], `t.position`);
  if (!task) {
    throw new TaskNotFoundError();
  }

  return task;
}

/** Every camp member by name, for the pickers. Org membership is read under row-level security, so only this camp's people appear. */
export async function readCampPeople(db: PoolClient, namedOnly = false): Promise<CampPerson[]> {
  // With `namedOnly`, only the caller and the people named on a project. Row-level security limits each lookup to the projects the
  // caller can see.
  const { rows } = await db.query<{ id: string; name: string; removed: boolean }>(
    `SELECT om.user_id AS id, u.name, om.removed_at IS NOT NULL AS removed
       FROM org_members om
       JOIN users u ON u.id = om.user_id
      WHERE NOT $1::boolean
         OR om.user_id = current_user_id()
         OR EXISTS (SELECT 1 FROM project_members p WHERE p.person_id = om.user_id)
         OR EXISTS (SELECT 1 FROM tasks t WHERE t.assignee_id = om.user_id AND t.deleted_at IS NULL)
         OR EXISTS (SELECT 1 FROM task_comments c WHERE c.author_id = om.user_id)
         OR EXISTS (SELECT 1 FROM project_activity a WHERE a.actor_id = om.user_id)
      ORDER BY u.name, om.user_id`,
    [namedOnly],
  );

  // Removed people stay, so old comments and finished tasks keep their names; pickers leave them out.
  return rows.map(({ id, name, removed }) => (removed ? { id, name, removed } : { id, name }));
}

/** The newest activity lines of a board. */
export async function readActivity(db: PoolClient, boardId: string): Promise<ActivityItem[]> {
  const rows = (
    await db.query<ActivityRow>(
      `SELECT id, project_id, task_id, task_title, actor_id, verb, detail, at
         FROM project_activity WHERE project_id = $1 ORDER BY at DESC, id DESC LIMIT ${ACTIVITY_LIMIT}`,
      [boardId],
    )
  ).rows;

  return rows.map(r => ({
    id: r.id,
    at: toIso(r.at),
    actorId: r.actor_id,
    boardId: r.project_id,
    taskId: r.task_id,
    taskTitle: r.task_title,
    verb: r.verb,
    detail: r.detail,
  }));
}

/**
 * The board's change marker, in one query. The board row carries it: a revision that goes up on every write to the board or anything on
 * it (triggers keep it), and the time of the last write. A board not visible to the reader has no row here, so it
 * reads as no changes.
 */
export async function readBoardChanges(db: PoolClient, boardId: string): Promise<BoardChanges> {
  const row = (
    await db.query<{ changed_at: Date | null; revision: string }>(
      `SELECT changed_at, revision::text AS revision FROM projects WHERE id = $1`,
      [boardId],
    )
  ).rows[0];
  if (!row) {
    return { changedAt: null, revision: 0 };
  }

  return { changedAt: row.changed_at ? toIso(row.changed_at) : null, revision: Number(row.revision) };
}

async function loadTasks(db: PoolClient, where: string, params: unknown[], order: string): Promise<Task[]> {
  const rows = (
    await db.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}, c.position AS column_position
         FROM tasks t JOIN project_columns c ON c.id = t.column_id
        WHERE ${where} ORDER BY ${order}`,
      params,
    )
  ).rows;
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map(r => r.id);
  const subtasks = (
    await db.query<SubtaskRow>(
      `SELECT id, task_id, title, done FROM subtasks WHERE task_id = ANY($1::uuid[]) ORDER BY created_at, id`,
      [ids],
    )
  ).rows;
  const comments = (
    await db.query<CommentRow>(
      `SELECT id, task_id, author_id, body, created_at FROM task_comments WHERE task_id = ANY($1::uuid[]) ORDER BY created_at, id`,
      [ids],
    )
  ).rows;

  return rows.map(r =>
    taskOf(
      r,
      subtasks.filter(s => s.task_id === r.id),
      comments.filter(c => c.task_id === r.id),
    ),
  );
}

function boardOf(b: BoardRow, columns: ColumnRow[]): Board {
  return {
    id: b.id,
    version: b.version,
    name: b.name,
    description: b.description,
    deadline: b.deadline,
    createdAt: toIso(b.created_at),
    columns: columns.map(c => ({ id: c.id, version: c.version, name: c.name, kind: c.kind })),
  };
}

function taskOf(r: TaskRow, subtasks: SubtaskRow[], comments: CommentRow[]): Task {
  const subtaskOut: Subtask[] = subtasks.map(s => ({ id: s.id, title: s.title, done: s.done }));
  const commentOut: Comment[] = comments.map(c => ({
    id: c.id,
    authorId: c.author_id,
    body: c.body,
    at: toIso(c.created_at),
  }));

  return {
    id: r.id,
    version: r.version,
    boardId: r.project_id,
    columnId: r.column_id,
    title: r.title,
    description: r.description,
    priority: r.priority,
    assigneeId: r.assignee_id,
    start: r.start,
    due: r.due,
    archived: r.archived,
    completedAt: r.completed_at ? toIso(r.completed_at) : null,
    createdAt: toIso(r.created_at),
    createdBy: r.created_by,
    subtasks: subtaskOut,
    // Raw, not yet presented: the service sets these per viewer (see KanbanService presentTask).
    mentionsCamper: false,
    childTextHidden: false,
    childMentions: [],
    comments: commentOut,
  };
}
