'use server';

import type { Board } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';
import type { BoardConflict } from './failures';

// Board changes need tasks:manage_board (admins and owners). A save or delete from a stale `expectedVersion` comes back as a `conflict`
// outcome (with the stored board) and nothing is written.

/** Renames a board or edits its name, description or deadline. `input` carries `expectedVersion`. */
export async function updateBoardAction(
  boardId: string,
  input: unknown,
): Promise<ActionOutcome<Board> | BoardConflict> {
  const outcome = await runKanbanAction([boardId], actor =>
    getRuntime().services.kanban.updateBoard(actor, boardId, input),
  );
  if (outcome.kind !== 'ok') {
    return outcome;
  }
  const result = outcome.value;

  return result.kind === 'conflict'
    ? { kind: 'conflict', currentVersion: result.currentVersion, board: result.board }
    : { kind: 'ok', value: result.board };
}

/**
 * Deletes a board with its columns, tasks and activity. Not a soft delete: the board's history goes with it. `input` carries
 * `expectedVersion`.
 */
export async function deleteBoardAction(boardId: string, input: unknown): Promise<ActionOutcome<void> | BoardConflict> {
  const outcome = await runKanbanAction([boardId], actor =>
    getRuntime().services.kanban.deleteBoard(actor, boardId, input),
  );
  if (outcome.kind !== 'ok') {
    return outcome;
  }
  const result = outcome.value;

  return result.kind === 'conflict'
    ? { kind: 'conflict', currentVersion: result.currentVersion, board: result.board }
    : { kind: 'ok', value: undefined };
}
