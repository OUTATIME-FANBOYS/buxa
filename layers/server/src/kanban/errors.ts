/*
 * Domain errors for the staff board. Adapters throw these; the service and the routes map them to outcomes. They are recognised by
 * `kind`, never `instanceof`, because Next.js can load a module more than once (see server/http/errors.ts).
 */

import type { Board, Column, Task } from '@buxa/contracts';
import type { MembershipRefusal } from '@buxa/domain';

export class BoardNotFoundError extends Error {
  readonly kind = 'board-not-found';
  constructor() {
    super('Board not found');
    this.name = 'BoardNotFoundError';
  }
}

export class ColumnNotFoundError extends Error {
  readonly kind = 'column-not-found';
  constructor() {
    super('Column not found');
    this.name = 'ColumnNotFoundError';
  }
}

export class TaskNotFoundError extends Error {
  readonly kind = 'task-not-found';
  constructor() {
    super('Task not found');
    this.name = 'TaskNotFoundError';
  }
}

export class SubtaskNotFoundError extends Error {
  readonly kind = 'subtask-not-found';
  constructor() {
    super('Subtask not found');
    this.name = 'SubtaskNotFoundError';
  }
}

/**
 * The task changed since the client last read it: its stored version is not the `expectedVersion` the client sent. Nothing is
 * written. `currentVersion` and `task` are the stored state, so the screen can show what changed and try again.
 */
export class TaskVersionConflictError extends Error {
  readonly kind = 'task-version-conflict';
  constructor(
    readonly currentVersion: number,
    readonly task: Task,
  ) {
    super('This task changed while you were editing it. Reload it and try again.');
    this.name = 'TaskVersionConflictError';
  }
}

/**
 * The column changed since the client last read it. Nothing is written. `currentVersion` and `column` are the stored state, the same
 * shape as TaskVersionConflictError, so the screen can show it and try again.
 */
export class ColumnVersionConflictError extends Error {
  readonly kind = 'column-version-conflict';
  constructor(
    readonly currentVersion: number,
    readonly column: Column,
  ) {
    super('This column changed while you were editing it. Reload it and try again.');
    this.name = 'ColumnVersionConflictError';
  }
}

/** The board changed since the client last read it. Nothing is written. Same shape as TaskVersionConflictError. */
export class BoardVersionConflictError extends Error {
  readonly kind = 'board-version-conflict';
  constructor(
    readonly currentVersion: number,
    readonly board: Board,
  ) {
    super('This board changed while you were editing it. Reload it and try again.');
    this.name = 'BoardVersionConflictError';
  }
}

/**
 * A project membership change the rules refuse (libs/domain/src/projects/membership.ts): the person is not on the project, is already
 * on it, is its creator, or is its last member. Nothing is written. The service maps the reason to a message.
 */
export class ProjectMemberRefusedError extends Error {
  readonly kind = 'project-member-refused';
  constructor(readonly reason: MembershipRefusal) {
    super(MEMBER_REFUSAL_MESSAGES[reason]);
    this.name = 'ProjectMemberRefusedError';
  }
}

const MEMBER_REFUSAL_MESSAGES: Record<MembershipRefusal, string> = {
  not_a_member: 'That person is not on this project.',
  already_a_member: 'That person is already on this project.',
  creator_always_member: 'The person who created the project stays on it.',
  creator_always_edit: 'The person who created the project always edits it.',
  last_member: 'A project needs at least one member.',
};

export const isProjectMemberRefused = (e: unknown): e is ProjectMemberRefusedError =>
  isKanbanError(e, 'project-member-refused');

/** The input is well formed but cannot be saved: a column move to the same column, an assignee who is not in the camp, and so on. */
export class KanbanValidationError extends Error {
  readonly kind = 'kanban-validation';
  constructor(message: string) {
    super(message);
    this.name = 'KanbanValidationError';
  }
}

/** True when the error carries this marker. Markers, not instanceof, so a module loaded twice still recognises its errors. */
export function isKanbanError(error: unknown, kind: string): boolean {
  return typeof error === 'object' && error !== null && 'kind' in error && error.kind === kind;
}

export const isBoardNotFound = (e: unknown): e is BoardNotFoundError => isKanbanError(e, 'board-not-found');
export const isColumnNotFound = (e: unknown): e is ColumnNotFoundError => isKanbanError(e, 'column-not-found');
export const isTaskNotFound = (e: unknown): e is TaskNotFoundError => isKanbanError(e, 'task-not-found');
export const isSubtaskNotFound = (e: unknown): e is SubtaskNotFoundError => isKanbanError(e, 'subtask-not-found');
export const isKanbanValidation = (e: unknown): e is KanbanValidationError => isKanbanError(e, 'kanban-validation');
export const isTaskVersionConflict = (e: unknown): e is TaskVersionConflictError =>
  isKanbanError(e, 'task-version-conflict');
export const isColumnVersionConflict = (e: unknown): e is ColumnVersionConflictError =>
  isKanbanError(e, 'column-version-conflict');
export const isBoardVersionConflict = (e: unknown): e is BoardVersionConflictError =>
  isKanbanError(e, 'board-version-conflict');
