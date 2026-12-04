'use server';

import type { Board } from '@buxa/contracts';
import type { Loaded } from '../classes/load';
import { getRuntime } from '../../../shared/runtime';
import { loadKanban } from './loadKanban';

/** Every board in the camp, oldest first, each with its columns. Needs tasks:read (every role, including a viewer). */
export async function loadBoards(): Promise<Loaded<Board[]>> {
  return loadKanban([], actor => getRuntime().services.kanban.listBoards(actor));
}
