'use server';

import type { BoardChanges } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { Loaded } from '../classes/load';
import { loadKanban } from './loadKanban';

/**
 * A board's change marker: when it last changed and how many changes it has had. One cheap read, meant to be polled by a screen to
 * decide whether to reload the board. Needs tasks:read.
 */
export async function loadBoardChanges(boardId: string): Promise<Loaded<BoardChanges>> {
  return loadKanban([boardId], actor => getRuntime().services.kanban.boardChanges(actor, boardId));
}
