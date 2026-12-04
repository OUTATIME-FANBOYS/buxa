import { isHttpError } from '../../../shared/http/errors';
import {
  isKanbanValidation,
  isBoardNotFound,
  isColumnNotFound,
  isTaskNotFound,
  isSubtaskNotFound,
} from '../../../kanban/errors';
import type { ActionOutcome } from '@buxa/shared';

export const NO_CAMP = 'Choose a camp first.';
export const BAD_ID = 'That item is not valid.';

/** The refusals a staff board action can hand back: a role that may not do this, or input (or a stale id) the screen can explain. */
export type KanbanRefusal = Extract<ActionOutcome<never>, { kind: 'forbidden' | 'invalid' }>;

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
    isSubtaskNotFound(error)
  ) {
    return { kind: 'invalid', message: error.message };
  }

  throw error;
}
