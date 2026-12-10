'use server';

import type { Task } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import type { Actor } from '@buxa/domain';
import type { TaskUpdateOutcome } from '../../../kanban/KanbanService';
import { runKanbanAction } from './runKanbanAction';
import type { TaskWriteOutcome } from './failures';

/**
 * Runs a task update or move. The service returns `ok` or `conflict`; both are values, so runKanbanAction wraps them in `ok`, and this
 * unwraps them again. A refusal or invalid input passes through unchanged.
 */
async function writeTask(
  ids: readonly string[],
  call: (actor: Actor) => Promise<TaskUpdateOutcome>,
): Promise<TaskWriteOutcome> {
  const outcome = await runKanbanAction(ids, call);
  if (outcome.kind !== 'ok') {
    return outcome;
  }
  const result = outcome.value;

  return result.kind === 'conflict'
    ? { kind: 'conflict', currentVersion: result.currentVersion, task: result.task }
    : { kind: 'ok', value: result.task };
}

/** Adds a task to a board's column. Needs tasks:create (staff and above). */
export async function createTaskAction(boardId: string, input: unknown): Promise<ActionOutcome<Task>> {
  return runKanbanAction([boardId], actor => getRuntime().services.kanban.createTask(actor, boardId, input));
}

/**
 * Edits a task's fields. Needs tasks:update; a move inside the patch also needs tasks:move (the service checks both). `input` carries
 * `expectedVersion`, the version the screen last read: a stale version comes back as a `conflict` outcome, with nothing written.
 */
export async function updateTaskAction(taskId: string, input: unknown): Promise<TaskWriteOutcome> {
  return writeTask([taskId], actor => getRuntime().services.kanban.updateTask(actor, taskId, input));
}

/**
 * Moves a task to a column, above `beforeTaskId` (or to the end when none is named). Only the position is sent, so this action cannot
 * edit other fields. `expectedVersion` is the version the screen last read; a stale one comes back as a `conflict` outcome. Needs
 * tasks:update and tasks:move.
 */
export async function moveTaskAction(
  taskId: string,
  target: { columnId: string; beforeTaskId?: string | null; expectedVersion: number },
): Promise<TaskWriteOutcome> {
  const patch = {
    columnId: target.columnId,
    beforeTaskId: target.beforeTaskId ?? null,
    expectedVersion: target.expectedVersion,
  };

  return writeTask([taskId, target.columnId], actor => getRuntime().services.kanban.updateTask(actor, taskId, patch));
}

/**
 * Deletes a task. It is a soft delete: the task leaves the board, its subtasks and comments are kept, and it can be restored within 30
 * days (restoreTaskAction). Needs tasks:delete (admins and owners).
 */
export async function deleteTaskAction(taskId: string): Promise<ActionOutcome<void>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.deleteTask(actor, taskId));
}

/** Brings a task deleted within the last 30 days back to the end of its column. Needs tasks:delete (admins and owners). */
export async function restoreTaskAction(taskId: string): Promise<ActionOutcome<Task>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.restoreTask(actor, taskId));
}
