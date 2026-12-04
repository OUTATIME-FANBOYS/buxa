import type { Actor } from '@buxa/domain';
import type {
  ActivityItem,
  Board,
  BoardChanges,
  BoardInput,
  Column,
  ColumnInput,
  ColumnPatch,
  Comment,
  CommentInput,
  Subtask,
  SubtaskInput,
  Task,
  TaskCreateInput,
  TaskUpdateInput,
} from '@buxa/contracts';

export type { ActivityItem, Board, Column, Comment, Subtask, Task } from '@buxa/contracts';

/**
 * Storage for the staff board: boards, columns, tasks, subtasks, comments and the activity log. Callers decide whether something may
 * happen (the service checks tasks:* first); the adapters only store, and they take inputs that the contract schemas already parsed.
 * Implementations persist each change and write its activity line in the same transaction, so a change never exists without its
 * entry. Every method is scoped to the actor's organisation. Missing rows are thrown as the errors in ./errors.ts after the
 * transaction is rolled back, so nothing is written for a refused change.
 */
export interface KanbanRepository {
  /** The camp's boards, oldest first, each with its columns in order. */
  listBoards(userId: string, orgId: string): Promise<Board[]>;
  /** The tasks of one board with their subtasks and comments. An unknown board gives an empty list. */
  listTasks(userId: string, orgId: string, boardId: string): Promise<Task[]>;
  /** The board's activity, newest first. */
  listActivity(userId: string, orgId: string, boardId: string): Promise<ActivityItem[]>;
  /**
   * The board's change marker: when it last changed and how many changes it has had, read in one query. Each change writes an
   * activity line in its transaction, so the activity log is the record of changes. An unknown board reads as no changes.
   */
  boardChanges(userId: string, orgId: string, boardId: string): Promise<BoardChanges>;
  /** Creates the board with the five default columns. Audits `created board`. */
  createBoard(actor: Actor, input: BoardInput): Promise<Board>;
  /** Appends a column to the board. Throws BoardNotFoundError. */
  createColumn(actor: Actor, boardId: string, input: ColumnInput): Promise<Column>;
  /** Changes a column. A change of kind re-applies the done rule to the tasks in it. Throws ColumnNotFoundError. */
  updateColumn(actor: Actor, columnId: string, patch: ColumnPatch): Promise<Column>;
  /**
   * Removes a column after moving its tasks to another column of the same board. Throws ColumnNotFoundError, KanbanValidationError
   * when the target is the column itself.
   */
  deleteColumn(actor: Actor, columnId: string, moveToColumnId: string): Promise<void>;
  /** Adds a task at the end of its column. Throws BoardNotFoundError, ColumnNotFoundError. */
  createTask(actor: Actor, boardId: string, input: TaskCreateInput): Promise<Task>;
  /**
   * Changes a task. A column change or a `beforeTaskId` places it in the target column (at the end when none is named). When the
   * stored version is not `patch.expectedVersion`, nothing is written and TaskVersionConflictError is thrown. A write raises the
   * task's version by 1, in the same transaction; an update that changes no value writes nothing and keeps the version. Throws
   * TaskNotFoundError, ColumnNotFoundError, KanbanValidationError (dates out of order, or an assignee outside the camp).
   */
  updateTask(actor: Actor, taskId: string, patch: TaskUpdateInput): Promise<Task>;
  /** Deletes a task with its subtasks and comments. Its activity lines stay, with the title it had. Throws TaskNotFoundError. */
  deleteTask(actor: Actor, taskId: string): Promise<void>;
  /** Adds a comment. Throws TaskNotFoundError. */
  addComment(actor: Actor, taskId: string, input: CommentInput): Promise<Comment>;
  /** Adds a subtask. Throws TaskNotFoundError. */
  addSubtask(actor: Actor, taskId: string, input: SubtaskInput): Promise<Subtask>;
  /** Flips a subtask's done flag. Throws TaskNotFoundError, SubtaskNotFoundError. */
  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask>;
}
