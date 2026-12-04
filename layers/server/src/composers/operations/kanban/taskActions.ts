'use server';

import type { Task } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';

/** Adds a task to a board's column. Needs tasks:create (staff and above). */
export async function createTaskAction(boardId: string, input: unknown): Promise<ActionOutcome<Task>> {
  return runKanbanAction([boardId], actor => getRuntime().services.kanban.createTask(actor, boardId, input));
}

/** Edits a task's fields. Needs tasks:update; a move inside the patch also needs tasks:move (the service checks both). */
export async function updateTaskAction(taskId: string, input: unknown): Promise<ActionOutcome<Task>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.updateTask(actor, taskId, input));
}

/**
 * Moves a task to a column, above `beforeTaskId` (or to the end when none is named). Only the position is sent, so this action cannot
 * edit other fields. Needs tasks:update and tasks:move.
 */
export async function moveTaskAction(
  taskId: string,
  target: { columnId: string; beforeTaskId?: string | null },
): Promise<ActionOutcome<Task>> {
  const patch = { columnId: target.columnId, beforeTaskId: target.beforeTaskId ?? null };

  return runKanbanAction([taskId, target.columnId], actor =>
    getRuntime().services.kanban.updateTask(actor, taskId, patch),
  );
}

/** Deletes a task with its subtasks and comments (its activity lines stay). Needs tasks:delete (admins and owners). */
export async function deleteTaskAction(taskId: string): Promise<ActionOutcome<void>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.deleteTask(actor, taskId));
}
