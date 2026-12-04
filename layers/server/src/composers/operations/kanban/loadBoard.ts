'use server';

import type { Board, Task } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import { notFound } from '../../../shared/http/errors';
import type { Loaded } from '../classes/load';
import { loadKanban } from './loadKanban';

/** One board with its columns, and its tasks with their subtasks and comments. Not found when the board is not in this camp. */
export async function loadBoard(boardId: string): Promise<Loaded<{ board: Board; tasks: Task[] }>> {
  return loadKanban([boardId], async actor => {
    const services = getRuntime().services.kanban;
    const board = (await services.listBoards(actor)).find(b => b.id === boardId);
    if (!board) {
      throw notFound('Board not found');
    }
    const tasks = await services.listTasks(actor, boardId);

    return { board, tasks };
  });
}
