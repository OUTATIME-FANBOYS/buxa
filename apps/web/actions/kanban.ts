'use server';

import { createBoardAction as createBoardActionImpl } from '@buxa/server/composers/operations/kanban/createBoardAction';
import {
  createColumnAction as createColumnActionImpl,
  updateColumnAction as updateColumnActionImpl,
  deleteColumnAction as deleteColumnActionImpl,
} from '@buxa/server/composers/operations/kanban/columnActions';
import {
  createTaskAction as createTaskActionImpl,
  updateTaskAction as updateTaskActionImpl,
  moveTaskAction as moveTaskActionImpl,
  deleteTaskAction as deleteTaskActionImpl,
} from '@buxa/server/composers/operations/kanban/taskActions';
import {
  addCommentAction as addCommentActionImpl,
  addSubtaskAction as addSubtaskActionImpl,
  toggleSubtaskAction as toggleSubtaskActionImpl,
} from '@buxa/server/composers/operations/kanban/taskDetailActions';
import { loadBoards as loadBoardsImpl } from '@buxa/server/composers/operations/kanban/loadBoards';
import { loadBoard as loadBoardImpl } from '@buxa/server/composers/operations/kanban/loadBoard';
import { loadActivity as loadActivityImpl } from '@buxa/server/composers/operations/kanban/loadActivity';

// Server action wrappers for the staff board. Client components import this module, never @buxa/server. Next.js allows only async
// functions to be exported from a 'use server' file, so each composer is wrapped rather than re-exported.

export async function loadBoards() {
  return loadBoardsImpl();
}

export async function loadBoard(...args: Parameters<typeof loadBoardImpl>) {
  return loadBoardImpl(...args);
}

export async function loadActivity(...args: Parameters<typeof loadActivityImpl>) {
  return loadActivityImpl(...args);
}

export async function createBoardAction(...args: Parameters<typeof createBoardActionImpl>) {
  return createBoardActionImpl(...args);
}

export async function createColumnAction(...args: Parameters<typeof createColumnActionImpl>) {
  return createColumnActionImpl(...args);
}

export async function updateColumnAction(...args: Parameters<typeof updateColumnActionImpl>) {
  return updateColumnActionImpl(...args);
}

export async function deleteColumnAction(...args: Parameters<typeof deleteColumnActionImpl>) {
  return deleteColumnActionImpl(...args);
}

export async function createTaskAction(...args: Parameters<typeof createTaskActionImpl>) {
  return createTaskActionImpl(...args);
}

export async function updateTaskAction(...args: Parameters<typeof updateTaskActionImpl>) {
  return updateTaskActionImpl(...args);
}

export async function moveTaskAction(...args: Parameters<typeof moveTaskActionImpl>) {
  return moveTaskActionImpl(...args);
}

export async function deleteTaskAction(...args: Parameters<typeof deleteTaskActionImpl>) {
  return deleteTaskActionImpl(...args);
}

export async function addCommentAction(...args: Parameters<typeof addCommentActionImpl>) {
  return addCommentActionImpl(...args);
}

export async function addSubtaskAction(...args: Parameters<typeof addSubtaskActionImpl>) {
  return addSubtaskActionImpl(...args);
}

export async function toggleSubtaskAction(...args: Parameters<typeof toggleSubtaskActionImpl>) {
  return toggleSubtaskActionImpl(...args);
}
