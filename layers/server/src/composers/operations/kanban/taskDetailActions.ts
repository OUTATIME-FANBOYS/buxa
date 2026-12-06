'use server';

import type { Comment, Subtask } from '@buxa/contracts';
import { getRuntime } from '../../../shared/runtime';
import type { ActionOutcome } from '@buxa/shared';
import { runKanbanAction } from './runKanbanAction';

// Comments and subtasks on one task. Each needs tasks:comment or tasks:update (staff and above).

export async function addCommentAction(taskId: string, input: unknown): Promise<ActionOutcome<Comment>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.addComment(actor, taskId, input));
}

export async function addSubtaskAction(taskId: string, input: unknown): Promise<ActionOutcome<Subtask>> {
  return runKanbanAction([taskId], actor => getRuntime().services.kanban.addSubtask(actor, taskId, input));
}

export async function toggleSubtaskAction(taskId: string, subtaskId: string): Promise<ActionOutcome<Subtask>> {
  return runKanbanAction([taskId, subtaskId], actor =>
    getRuntime().services.kanban.toggleSubtask(actor, taskId, subtaskId),
  );
}
