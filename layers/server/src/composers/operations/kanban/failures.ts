import { isHttpError } from '../../../shared/http/errors';
import {
  isKanbanValidation,
  isBoardNotFound,
  isColumnNotFound,
  isTaskNotFound,
  isSubtaskNotFound,
  isProjectMemberRefused,
} from '../../../kanban/errors';
import type { ActionOutcome } from '@buxa/shared';
import type { Board, Column, Task } from '@buxa/contracts';

export const NO_CAMP = 'Choose a camp first.';
export const BAD_ID = 'That item is not valid.';

/** The refusals a staff board action can hand back: a role that may not do this, or input (or a stale id) the screen can explain. */
export type KanbanRefusal = Extract<ActionOutcome<never>, { kind: 'forbidden' | 'invalid' }>;

/**
 * A save refused because the task changed since the screen read it. Nothing was written. The screen shows the current task and lets
 * the person try again. This is an expected outcome, not a failure: it is returned, not thrown.
 */
export interface KanbanConflict {
  kind: 'conflict';
  currentVersion: number;
  task: Task;
}

/** What a task update or move hands back: the saved task, a conflict, or one of the refusals. */
export type TaskWriteOutcome = ActionOutcome<Task> | KanbanConflict;

/** A column or board save refused because it changed since the screen read it. The same shape as KanbanConflict, for the column or board. */
export interface ColumnConflict {
  kind: 'conflict';
  currentVersion: number;
  column: Column;
}

export interface BoardConflict {
  kind: 'conflict';
  currentVersion: number;
  board: Board;
}

/**
 * Turns the failures a person can cause into the outcome the board shows. 403 is a permission refusal (the service's message, which
 * also explains an archived camp). 400, a validation error and a missing board, column, task or subtask are `invalid` with the
 * message the service wrote. Anything else (a bug, the database being down) is rethrown for the error boundary.
 */
export function kanbanFailure(error: unknown): KanbanRefusal {
  if (isHttpError(error)) {
    if (error.statusCode === 403) {
      return { kind: 'forbidden', message: error.message || 'Your role cannot do this.' };
    }
    if (error.statusCode === 400 || error.statusCode === 429) {
      return { kind: 'invalid', message: error.message };
    }
    throw error;
  }
  if (
    isKanbanValidation(error) ||
    isBoardNotFound(error) ||
    isColumnNotFound(error) ||
    isTaskNotFound(error) ||
    isSubtaskNotFound(error) ||
    isProjectMemberRefused(error)
  ) {
    return { kind: 'invalid', message: error.message };
  }

  throw error;
}
