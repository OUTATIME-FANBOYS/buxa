import type { Actor, ProjectAccess } from '@buxa/domain';
import type {
  ActivityItem,
  Board,
  BoardChanges,
  BoardDeleteInput,
  BoardInput,
  BoardUpdateInput,
  CampPerson,
  Column,
  ColumnInput,
  ColumnMoveInput,
  ColumnUpdateInput,
  Comment,
  CommentInput,
  DeleteColumnInput,
  ProjectMember,
  Subtask,
  SubtaskInput,
  Task,
  TaskCreateInput,
  TaskUpdateInput,
} from '@buxa/contracts';

export type { ActivityItem, Board, Column, Comment, ProjectMember, Subtask, Task } from '@buxa/contracts';

/**
 * Storage for the staff board: boards, columns, tasks, subtasks, comments and the activity log. Callers decide whether something may
 * happen (the service checks tasks:* first); the adapters only store, and they take inputs that the contract schemas already parsed.
 * Implementations persist each change and write its activity line in the same transaction, so a change never exists without its
 * entry. Every method is scoped to the actor's organisation. Missing rows are thrown as the errors in ./errors.ts after the
 * transaction is rolled back, so nothing is written for a refused change.
 *
 * Deleting a task or a column is a soft delete: the row stays with deleted_at set, normal reads leave it out, and restoreTask or
 * restoreColumn brings it back within 30 days. A change that carries `expectedVersion` throws the conflict error when the stored
 * version differs, and writes nothing.
 */
export interface KanbanRepository {
  /**
   * The boards the user can see, oldest first, each with its live columns in order. A board is visible to an admin, and otherwise to
   * anyone who is one of its members, owners included (see can_see_project and libs/domain/src/projects).
   */
  listBoards(userId: string, orgId: string): Promise<Board[]>;
  /** Every camp member, by name, for the assignee and member pickers. Any camp member may read it (tasks:read). */
  /** The camp's people by name. With `namedOnly`, only the caller and the people named on a project. */
  listCampPeople(userId: string, orgId: string, namedOnly?: boolean): Promise<CampPerson[]>;
  /** The members of one project, creator first, then in the order they were added. An invisible project gives an empty list. */
  listProjectMembers(userId: string, orgId: string, boardId: string): Promise<ProjectMember[]>;
  /**
   * Adds a camp person to a project. Throws BoardNotFoundError (also for a project the actor cannot see), ProjectMemberRefusedError
   * (already a member), and KanbanValidationError when the person is not in the camp. Writes one activity line.
   */
  addProjectMember(actor: Actor, boardId: string, personId: string): Promise<ProjectMember>;
  /**
   * Removes a member. Throws BoardNotFoundError and ProjectMemberRefusedError (not a member, the creator, or the last member). Writes one
   * activity line.
   */
  removeProjectMember(actor: Actor, boardId: string, personId: string): Promise<void>;
  /** Changes a member's access (edit or view). Throws BoardNotFoundError, or ProjectMemberRefusedError for the creator or a non-member. */
  setProjectMemberAccess(actor: Actor, boardId: string, personId: string, access: ProjectAccess): Promise<void>;
  /** The live tasks of one board with their subtasks and comments. An unknown board gives an empty list. */
  listTasks(userId: string, orgId: string, boardId: string): Promise<Task[]>;
  /** The camper @-mentions on the live tasks of one board, with each person's name. Only the service reads this; it decides what a viewer sees. */
  listTaskChildMentions(
    userId: string,
    orgId: string,
    boardId: string,
  ): Promise<Array<{ taskId: string; personId: string; name: string }>>;
  /** Records that a task names this person as a camper. Idempotent. Throws when the task or person is not in the camp. */
  addTaskChildMention(actor: Actor, taskId: string, personId: string): Promise<void>;
  /** Removes a camper mention from a task. Idempotent. */
  removeTaskChildMention(actor: Actor, taskId: string, personId: string): Promise<void>;
  /** The board's activity, newest first. */
  listActivity(userId: string, orgId: string, boardId: string): Promise<ActivityItem[]>;
  /**
   * The board's change marker: when it last changed and how many changes it has had, read in one query. Each change writes an activity
   * line in its transaction, so the activity log is the record of changes. An unknown board reads as no changes.
   */
  boardChanges(userId: string, orgId: string, boardId: string): Promise<BoardChanges>;
  /**
   * Creates the board with the five default columns, the creator as its creator member, and the picked `input.memberIds` as members.
   * Throws KanbanValidationError when a picked person is not in the camp. Audits `created board`.
   */
  createBoard(actor: Actor, input: BoardInput): Promise<Board>;
  /**
   * Changes a board's own fields. Throws BoardNotFoundError and BoardVersionConflictError (stale `expectedVersion`). A change that
   * alters no value writes nothing and keeps the version.
   */
  updateBoard(actor: Actor, boardId: string, patch: BoardUpdateInput): Promise<Board>;
  /**
   * Removes the board with its columns, tasks and activity (the activity goes with the board). Throws BoardNotFoundError and
   * BoardVersionConflictError.
   */
  deleteBoard(actor: Actor, boardId: string, input: BoardDeleteInput): Promise<void>;
  /** Appends a column to the board. Throws BoardNotFoundError. */
  createColumn(actor: Actor, boardId: string, input: ColumnInput): Promise<Column>;
  /**
   * Changes a column. A change of kind re-applies the done rule to the tasks in it. Throws ColumnNotFoundError and
   * ColumnVersionConflictError (stale `expectedVersion`). A change that alters no value writes nothing and keeps the version.
   */
  updateColumn(actor: Actor, columnId: string, patch: ColumnUpdateInput): Promise<Column>;
  /**
   * Places a live column before `beforeColumnId` of the same board (last when null). Throws ColumnNotFoundError,
   * ColumnVersionConflictError, and KanbanValidationError when the column is placed before itself. A move that changes no order
   * writes nothing.
   */
  moveColumn(actor: Actor, columnId: string, input: ColumnMoveInput): Promise<Column>;
  /**
   * Soft-deletes a column after moving all its tasks (live and deleted) to another live column of the same board. Throws
   * ColumnNotFoundError, ColumnVersionConflictError, and KanbanValidationError when the target is the column itself.
   */
  deleteColumn(actor: Actor, columnId: string, input: DeleteColumnInput): Promise<void>;
  /**
   * Brings a soft-deleted column back, at the end of its board. Throws ColumnNotFoundError when it is not deleted (or not visible), and
   * KanbanValidationError when it was deleted more than 30 days ago.
   */
  restoreColumn(actor: Actor, columnId: string): Promise<Column>;
  /** Adds a task at the end of its column. Throws BoardNotFoundError, ColumnNotFoundError. */
  createTask(actor: Actor, boardId: string, input: TaskCreateInput): Promise<Task>;
  /**
   * Changes a task. A column change or a `beforeTaskId` places it in the target column (at the end when none is named). When the
   * stored version is not `patch.expectedVersion`, nothing is written and TaskVersionConflictError is thrown. A write raises the
   * task's version by 1, in the same transaction; an update that changes no value writes nothing and keeps the version. Throws
   * TaskNotFoundError (also for a deleted task), ColumnNotFoundError, KanbanValidationError (dates out of order, or an assignee
   * outside the camp).
   */
  updateTask(actor: Actor, taskId: string, patch: TaskUpdateInput): Promise<Task>;
  /**
   * Soft-deletes a task: its row stays, with its subtasks and comments, and it leaves the board. Its activity line keeps the task id
   * and title. Throws TaskNotFoundError.
   */
  deleteTask(actor: Actor, taskId: string): Promise<void>;
  /**
   * Brings a soft-deleted task back to the end of its column. Throws TaskNotFoundError when it is not deleted (or not visible), and
   * KanbanValidationError when it was deleted more than 30 days ago.
   */
  restoreTask(actor: Actor, taskId: string): Promise<Task>;
  /** Adds a comment. Throws TaskNotFoundError. */
  addComment(actor: Actor, taskId: string, input: CommentInput): Promise<Comment>;
  /** Adds a subtask. Throws TaskNotFoundError. */
  addSubtask(actor: Actor, taskId: string, input: SubtaskInput): Promise<Subtask>;
  /** Flips a subtask's done flag. Throws TaskNotFoundError, SubtaskNotFoundError. */
  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask>;
}
