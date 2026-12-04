'use server';

import type { Board } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';

/** Creates a board with the five default columns. Needs tasks:manage_board (admins and owners). */
export async function createBoardAction(input: unknown): Promise<ActionOutcome<Board>> {
  return runKanbanAction([], actor => getRuntime().services.kanban.createBoard(actor, input));
}
