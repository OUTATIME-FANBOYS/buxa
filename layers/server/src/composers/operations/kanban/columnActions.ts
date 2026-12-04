'use server';

import type { Column } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';

// Column changes need tasks:manage_board (admins and owners). Each one returns the column's outcome, or the refusal.

export async function createColumnAction(boardId: string, input: unknown): Promise<ActionOutcome<Column>> {
  return runKanbanAction([boardId], actor => getRuntime().services.kanban.createColumn(actor, boardId, input));
}

export async function updateColumnAction(columnId: string, input: unknown): Promise<ActionOutcome<Column>> {
  return runKanbanAction([columnId], actor => getRuntime().services.kanban.updateColumn(actor, columnId, input));
}

/** Deletes a column after moving its tasks to `moveToColumnId` (both in the same board). */
export async function deleteColumnAction(columnId: string, input: unknown): Promise<ActionOutcome<void>> {
  return runKanbanAction([columnId], actor => getRuntime().services.kanban.deleteColumn(actor, columnId, input));
}
