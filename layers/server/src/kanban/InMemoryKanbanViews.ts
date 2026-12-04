import type { ActivityItem, Board, Column, ColumnKind, Comment, Priority, Subtask, Task } from '@buxa/contracts';
import type { TaskFields } from './rules';

/* The in-memory store's rows, and how each becomes the shape the contract returns. Dates are ISO strings, as on the wire. */

export interface StoredBoard {
  id: string;
  orgId: string;
  name: string;
  description: string;
  deadline: string | null;
  createdAt: string;
}

export interface StoredColumn {
  id: string;
  orgId: string;
  boardId: string;
  name: string;
  kind: ColumnKind;
  position: number;
}

export interface StoredTask {
  id: string;
  version: number;
  orgId: string;
  boardId: string;
  columnId: string;
  title: string;
  description: string;
  priority: Priority;
  assigneeId: string | null;
  start: string | null;
  due: string | null;
  position: number;
  archived: boolean;
  completedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface StoredSubtask {
  id: string;
  orgId: string;
  taskId: string;
  title: string;
  done: boolean;
}

export interface StoredComment {
  id: string;
  orgId: string;
  taskId: string;
  authorId: string | null;
  body: string;
  at: string;
}

export interface StoredActivity {
  id: string;
  orgId: string;
  boardId: string;
  taskId: string | null;
  taskTitle: string | null;
  actorId: string | null;
  verb: string;
  detail: string;
  at: string;
}

export const columnView = (c: StoredColumn): Column => ({ id: c.id, name: c.name, kind: c.kind });

export function boardView(b: StoredBoard, columns: StoredColumn[]): Board {
  return {
    id: b.id,
    name: b.name,
    description: b.description,
    deadline: b.deadline,
    createdAt: b.createdAt,
    columns: columns
      .filter(c => c.boardId === b.id)
      .sort((x, y) => x.position - y.position)
      .map(columnView),
  };
}

export function taskView(t: StoredTask, subtasks: StoredSubtask[], comments: StoredComment[]): Task {
  return {
    id: t.id,
    version: t.version,
    boardId: t.boardId,
    columnId: t.columnId,
    title: t.title,
    description: t.description,
    priority: t.priority,
    assigneeId: t.assigneeId,
    start: t.start,
    due: t.due,
    archived: t.archived,
    completedAt: t.completedAt,
    createdAt: t.createdAt,
    createdBy: t.createdBy,
    subtasks: subtasks.filter(s => s.taskId === t.id).map(subtaskView),
    comments: comments.filter(c => c.taskId === t.id).map(commentView),
  };
}

export const subtaskView = (s: StoredSubtask): Subtask => ({ id: s.id, title: s.title, done: s.done });

export const commentView = (c: StoredComment): Comment => ({ id: c.id, authorId: c.authorId, body: c.body, at: c.at });

export const activityView = (a: StoredActivity): ActivityItem => ({
  id: a.id,
  at: a.at,
  actorId: a.actorId,
  boardId: a.boardId,
  taskId: a.taskId,
  taskTitle: a.taskTitle,
  verb: a.verb,
  detail: a.detail,
});

/** The fields an activity line describes, read from a stored task and its column. */
export const taskFields = (t: StoredTask, column: StoredColumn): TaskFields => ({
  title: t.title,
  description: t.description,
  priority: t.priority,
  assigneeId: t.assigneeId,
  start: t.start,
  due: t.due,
  archived: t.archived,
  columnId: column.id,
  columnName: column.name,
});
