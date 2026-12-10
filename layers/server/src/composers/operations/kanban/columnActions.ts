'use server';

import type { Column } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';
import type { ColumnConflict } from './failures';

// Column changes need tasks:manage_board (admins and owners). Each returns the column's outcome, or the refusal. A save from a stale
// `expectedVersion` comes back as a `conflict` outcome (with the stored column) and nothing is written.

export async function createColumnAction(boardId: string, input: unknown): Promise<ActionOutcome<Column>> {
  return runKanbanAction([boardId], actor => getRuntime().services.kanban.createColumn(actor, boardId, input));
}

/** Renames a column or changes its kind. `input` carries `expectedVersion`, the version the screen last read. */
export async function updateColumnAction(
  columnId: string,
  input: unknown,
): Promise<ActionOutcome<Column> | ColumnConflict> {
  const outcome = await runKanbanAction([columnId], actor =>
    getRuntime().services.kanban.updateColumn(actor, columnId, input),
  );

  return unwrapColumn(outcome);
}

/** Places a column before `beforeColumnId` of its board (or last when none is named). Needs `expectedVersion` in `input`. */
export async function moveColumnAction(
  columnId: string,
  input: unknown,
): Promise<ActionOutcome<Column> | ColumnConflict> {
  const outcome = await runKanbanAction([columnId], actor =>
    getRuntime().services.kanban.moveColumn(actor, columnId, input),
  );

  return unwrapColumn(outcome);
}

/** Deletes a column after moving its tasks to `moveToColumnId` (both in the same board). Needs `expectedVersion` in `input`. */
export async function deleteColumnAction(
  columnId: string,
  input: unknown,
): Promise<ActionOutcome<void> | ColumnConflict> {
  const outcome = await runKanbanAction([columnId], actor =>
    getRuntime().services.kanban.deleteColumn(actor, columnId, input),
  );
  if (outcome.kind !== 'ok') {
    return outcome;
  }
  const result = outcome.value;

  return result.kind === 'conflict'
    ? { kind: 'conflict', currentVersion: result.currentVersion, column: result.column }
    : { kind: 'ok', value: undefined };
}

/** Brings a column deleted within the last 30 days back, at the end of its board. Needs tasks:manage_board. */
export async function restoreColumnAction(columnId: string): Promise<ActionOutcome<Column>> {
  return runKanbanAction([columnId], actor => getRuntime().services.kanban.restoreColumn(actor, columnId));
}

/** Unwraps a service outcome (ok or conflict) into the screen's outcome. A refusal or invalid input passes through unchanged. */
function unwrapColumn(
  outcome: ActionOutcome<{ kind: 'ok'; column: Column } | { kind: 'conflict'; currentVersion: number; column: Column }>,
): ActionOutcome<Column> | ColumnConflict {
  if (outcome.kind !== 'ok') {
    return outcome;
  }
  const result = outcome.value;

  return result.kind === 'conflict'
    ? { kind: 'conflict', currentVersion: result.currentVersion, column: result.column }
    : { kind: 'ok', value: result.column };
}
