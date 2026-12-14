'use server';

import type { ActionOutcome } from '@buxa/shared';
import type { StoredProjectSummary } from '../../../projectSummary/ProjectSummaryRepository';
import { getRuntime } from '../../../shared/runtime';
import { runKanbanAction } from '../kanban/runKanbanAction';

/**
 * Writes a fresh summary of a project for its members, stored and audited. Any person who can see the project may ask (tasks:read);
 * the summary never changes a task. A project the person cannot see is not found.
 */
export async function generateProjectSummaryAction(projectId: string): Promise<ActionOutcome<StoredProjectSummary>> {
  return runKanbanAction([projectId], actor => getRuntime().services.projectSummary.generate(actor, projectId));
}
