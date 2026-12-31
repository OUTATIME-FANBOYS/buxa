import type { z } from 'zod';
import { can, canSeeChildDetails, type Actor } from '@buxa/domain';
import {
  AddProjectMemberInputSchema,
  SetProjectAccessInputSchema,
  BoardDeleteInputSchema,
  BoardInputSchema,
  BoardUpdateInputSchema,
  ColumnInputSchema,
  ColumnMoveInputSchema,
  ColumnUpdateInputSchema,
  CommentInputSchema,
  DeleteColumnInputSchema,
  SubtaskInputSchema,
  TaskCreateInputSchema,
  TaskUpdateInputSchema,
  type ActivityItem,
  type Board,
  type BoardChanges,
  type CampPerson,
  type Column,
  type Comment,
  type ProjectMember,
  type Subtask,
  type Task,
} from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import { forbidden } from '../shared/http/errors';
import { presentActivity, presentTask } from './presentTask';
import type { KanbanRepository } from './KanbanRepository';
import {
  isBoardVersionConflict,
  isColumnVersionConflict,
  isTaskVersionConflict,
  KanbanValidationError,
} from './errors';

/**
 * What an update or move hands back. `ok` is the saved task. `conflict` means the task changed since the client read it: nothing was
 * written, and `currentVersion` and `task` are the stored state for the screen to show before the person tries again.
 */
export type TaskUpdateOutcome = { kind: 'ok'; task: Task } | { kind: 'conflict'; currentVersion: number; task: Task };

/** A column update or move: the saved column, or the stored column when `expectedVersion` was stale (nothing written). */
type ColumnOutcome = { kind: 'ok'; column: Column } | { kind: 'conflict'; currentVersion: number; column: Column };

/** A column delete: done, or the stored column when `expectedVersion` was stale (nothing written). */
type ColumnDeleteOutcome = { kind: 'ok' } | { kind: 'conflict'; currentVersion: number; column: Column };

/** A board edit: the saved board, or the stored board when `expectedVersion` was stale (nothing written). */
type BoardOutcome = { kind: 'ok'; board: Board } | { kind: 'conflict'; currentVersion: number; board: Board };

/** A board delete: done, or the stored board when `expectedVersion` was stale (nothing written). */
type BoardDeleteOutcome = { kind: 'ok' } | { kind: 'conflict'; currentVersion: number; board: Board };

/**
 * What a screen or an API route may ask of the staff board. Each method checks its permission first (a denial is a 403, so a viewer
 * learns nothing about the input), then validates the input with the contract schema, then calls the repository. The actions are the
 * tasks:* grants in libs/domain/src/permissions.ts: viewers read; staff create, edit, move, comment and toggle subtasks; admins and
 * owners manage boards and columns, delete and restore tasks and columns. Moving a task needs tasks:move as well as tasks:update.
 */
export interface KanbanService {
  listBoards(actor: Actor): Promise<Board[]>;
  /** The camp's people by name, for the pickers (tasks:read). */
  listCampPeople(actor: Actor): Promise<CampPerson[]>;
  listTasks(actor: Actor, boardId: string): Promise<Task[]>;
  listActivity(actor: Actor, boardId: string): Promise<ActivityItem[]>;
  /** The board's change marker (tasks:read). One query; see KanbanRepository.boardChanges. */
  boardChanges(actor: Actor, boardId: string): Promise<BoardChanges>;
  /** The members of a project (tasks:read). A project the caller cannot see has no members to show. */
  listProjectMembers(actor: Actor, boardId: string): Promise<ProjectMember[]>;
  /** Adds a camp person to a project. Needs tasks:manage_board (admin and owner). */
  addProjectMember(actor: Actor, boardId: string, input: unknown): Promise<ProjectMember>;
  /** Removes a member from a project. Needs tasks:manage_board. The creator and the last member cannot be removed. */
  removeProjectMember(actor: Actor, boardId: string, personId: string): Promise<void>;
  setProjectMemberAccess(actor: Actor, boardId: string, input: unknown): Promise<void>;
  /** Creates a project (a board). Needs tasks:manage_board. The creator becomes its member; `memberIds` are the people picked. */
  createBoard(actor: Actor, input: unknown): Promise<Board>;
  /** Renames or edits a board when `expectedVersion` matches; otherwise returns a conflict outcome and writes nothing. */
  updateBoard(actor: Actor, boardId: string, input: unknown): Promise<BoardOutcome>;
  /** Deletes a board when `expectedVersion` matches; otherwise returns a conflict outcome and writes nothing. */
  deleteBoard(actor: Actor, boardId: string, input: unknown): Promise<BoardDeleteOutcome>;
  createColumn(actor: Actor, boardId: string, input: unknown): Promise<Column>;
  updateColumn(actor: Actor, columnId: string, input: unknown): Promise<ColumnOutcome>;
  moveColumn(actor: Actor, columnId: string, input: unknown): Promise<ColumnOutcome>;
  deleteColumn(actor: Actor, columnId: string, input: unknown): Promise<ColumnDeleteOutcome>;
  restoreColumn(actor: Actor, columnId: string): Promise<Column>;
  createTask(actor: Actor, boardId: string, input: unknown): Promise<Task>;
  /** Changes a task when `expectedVersion` matches the stored version; otherwise returns a conflict outcome and writes nothing. */
  updateTask(actor: Actor, taskId: string, input: unknown): Promise<TaskUpdateOutcome>;
  /** Soft-deletes a task. It can be restored within 30 days. */
  deleteTask(actor: Actor, taskId: string): Promise<void>;
  restoreTask(actor: Actor, taskId: string): Promise<Task>;
  addComment(actor: Actor, taskId: string, input: unknown): Promise<Comment>;
  addSubtask(actor: Actor, taskId: string, input: unknown): Promise<Subtask>;
  toggleSubtask(actor: Actor, taskId: string, subtaskId: string): Promise<Subtask>;
  /** Marks that a task names a camper (an @-mention). Needs tasks:update. Idempotent. The viewer-specific view comes back on the next read. */
  addChildMention(actor: Actor, taskId: string, personId: string): Promise<void>;
  /** Removes a camper mention. Needs tasks:update. Idempotent. */
  removeChildMention(actor: Actor, taskId: string, personId: string): Promise<void>;
}

interface KanbanServiceDeps {
  repo: KanbanRepository;
}

export function createKanbanService({ repo }: KanbanServiceDeps): KanbanService {
  /** The camper mentions on one board, for presenting its tasks. Read on every task-returning call so no path skips the rule. */
  const mentionsOn = (actor: Actor, boardId: string) => repo.listTaskChildMentions(actor.userId, actor.orgId, boardId);

  return {
    async listCampPeople(actor) {
      assertAllowed(actor, 'tasks:read');

      // Someone who only reads is told the names their boards show, not everyone in the camp.
      return repo.listCampPeople(actor.userId, actor.orgId, !can(actor, 'tasks:update'));
    },

    async listBoards(actor) {
      assertAllowed(actor, 'tasks:read');

      return repo.listBoards(actor.userId, actor.orgId);
    },

    async listTasks(actor, boardId) {
      assertAllowed(actor, 'tasks:read');

      const [tasks, mentions] = await Promise.all([
        repo.listTasks(actor.userId, actor.orgId, boardId),
        mentionsOn(actor, boardId),
      ]);

      return tasks.map(task => presentTask(actor, task, mentions));
    },

    async listActivity(actor, boardId) {
      assertAllowed(actor, 'tasks:read');

      const [lines, mentions] = await Promise.all([
        repo.listActivity(actor.userId, actor.orgId, boardId),
        mentionsOn(actor, boardId),
      ]);

      return lines.map(line => presentActivity(actor, line, mentions));
    },

    async boardChanges(actor, boardId) {
      assertAllowed(actor, 'tasks:read');

      return repo.boardChanges(actor.userId, actor.orgId, boardId);
    },

    async listProjectMembers(actor, boardId) {
      assertAllowed(actor, 'tasks:read');

      return repo.listProjectMembers(actor.userId, actor.orgId, boardId);
    },

    async addProjectMember(actor, boardId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const { personId } = parse(AddProjectMemberInputSchema, input);

      return repo.addProjectMember(actor, boardId, personId);
    },

    async setProjectMemberAccess(actor, boardId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const { personId, access } = parse(SetProjectAccessInputSchema, input);

      return repo.setProjectMemberAccess(actor, boardId, personId, access);
    },

    async removeProjectMember(actor, boardId, personId) {
      assertAllowed(actor, 'tasks:manage_board');
      parse(AddProjectMemberInputSchema, { personId });

      return repo.removeProjectMember(actor, boardId, personId);
    },

    async createBoard(actor, input) {
      assertAllowed(actor, 'tasks:manage_board');

      return repo.createBoard(actor, parse(BoardInputSchema, input));
    },

    async updateBoard(actor, boardId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const patch = parse(BoardUpdateInputSchema, input);
      try {
        return { kind: 'ok', board: await repo.updateBoard(actor, boardId, patch) };
      } catch (error) {
        if (isBoardVersionConflict(error)) {
          return { kind: 'conflict', currentVersion: error.currentVersion, board: error.board };
        }
        throw error;
      }
    },

    async deleteBoard(actor, boardId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const parsed = parse(BoardDeleteInputSchema, input);
      try {
        await repo.deleteBoard(actor, boardId, parsed);

        return { kind: 'ok' };
      } catch (error) {
        if (isBoardVersionConflict(error)) {
          return { kind: 'conflict', currentVersion: error.currentVersion, board: error.board };
        }
        throw error;
      }
    },

    async createColumn(actor, boardId, input) {
      assertAllowed(actor, 'tasks:manage_board');

      return repo.createColumn(actor, boardId, parse(ColumnInputSchema, input));
    },

    async updateColumn(actor, columnId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const patch = parse(ColumnUpdateInputSchema, input);
      try {
        return { kind: 'ok', column: await repo.updateColumn(actor, columnId, patch) };
      } catch (error) {
        if (isColumnVersionConflict(error)) {
          return { kind: 'conflict', currentVersion: error.currentVersion, column: error.column };
        }
        throw error;
      }
    },

    async moveColumn(actor, columnId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const move = parse(ColumnMoveInputSchema, input);
      try {
        return { kind: 'ok', column: await repo.moveColumn(actor, columnId, move) };
      } catch (error) {
        if (isColumnVersionConflict(error)) {
          return { kind: 'conflict', currentVersion: error.currentVersion, column: error.column };
        }
        throw error;
      }
    },

    async deleteColumn(actor, columnId, input) {
      assertAllowed(actor, 'tasks:manage_board');
      const parsed = parse(DeleteColumnInputSchema, input);
      try {
        await repo.deleteColumn(actor, columnId, parsed);

        return { kind: 'ok' };
      } catch (error) {
        if (isColumnVersionConflict(error)) {
          return { kind: 'conflict', currentVersion: error.currentVersion, column: error.column };
        }
        throw error;
      }
    },

    async restoreColumn(actor, columnId) {
      assertAllowed(actor, 'tasks:manage_board');

      return repo.restoreColumn(actor, columnId);
    },

    async createTask(actor, boardId, input) {
      assertAllowed(actor, 'tasks:create');

      const task = await repo.createTask(actor, boardId, parse(TaskCreateInputSchema, input));

      return presentTask(actor, task, await mentionsOn(actor, task.boardId));
    },

    async updateTask(actor, taskId, input) {
      assertAllowed(actor, 'tasks:update');
      const patch = parse(TaskUpdateInputSchema, input);
      if (patch.columnId !== undefined || patch.beforeTaskId !== undefined) {
        assertAllowed(actor, 'tasks:move');
      }
      // Only a person who may see child details writes task text. Otherwise a save could overwrite text on a child-linked task that the
      // person cannot see. Such a person can still move the task and set its status, assignee and dates. This is stricter than the read
      // rule: a name typed as plain text cannot be detected until the flag-on-save check (step 4B) is built.
      if ((patch.title !== undefined || patch.description !== undefined) && !canSeeChildDetails(actor)) {
        throw forbidden('Your role cannot change the text of a task.');
      }
      try {
        const saved = await repo.updateTask(actor, taskId, patch);

        return { kind: 'ok', task: presentTask(actor, saved, await mentionsOn(actor, saved.boardId)) };
      } catch (error) {
        if (isTaskVersionConflict(error)) {
          const stored = presentTask(actor, error.task, await mentionsOn(actor, error.task.boardId));

          return { kind: 'conflict', currentVersion: error.currentVersion, task: stored };
        }
        throw error;
      }
    },

    async deleteTask(actor, taskId) {
      assertAllowed(actor, 'tasks:delete');

      return repo.deleteTask(actor, taskId);
    },

    async restoreTask(actor, taskId) {
      assertAllowed(actor, 'tasks:delete');

      const task = await repo.restoreTask(actor, taskId);

      return presentTask(actor, task, await mentionsOn(actor, task.boardId));
    },

    async addChildMention(actor, taskId, personId) {
      assertAllowed(actor, 'tasks:update');

      await repo.addTaskChildMention(actor, taskId, personId);
    },

    async removeChildMention(actor, taskId, personId) {
      assertAllowed(actor, 'tasks:update');

      await repo.removeTaskChildMention(actor, taskId, personId);
    },

    async addComment(actor, taskId, input) {
      assertAllowed(actor, 'tasks:comment');

      return repo.addComment(actor, taskId, parse(CommentInputSchema, input));
    },

    async addSubtask(actor, taskId, input) {
      assertAllowed(actor, 'tasks:update');

      return repo.addSubtask(actor, taskId, parse(SubtaskInputSchema, input));
    },

    async toggleSubtask(actor, taskId, subtaskId) {
      assertAllowed(actor, 'tasks:update');

      return repo.toggleSubtask(actor, taskId, subtaskId);
    },
  };
}

/** Parses an input with its contract schema. The first message is safe to show; the rest are dropped. */
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new KanbanValidationError(result.error.issues[0]?.message ?? 'Check the form and try again.');
  }

  return result.data;
}
