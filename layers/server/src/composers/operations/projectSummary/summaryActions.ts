'use server';

import type { ActionOutcome } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { runKanbanAction } from '../kanban/runKanbanAction';
import { campClock } from '../attendance/campActor';
import { toProjectSummaryView, type ProjectSummaryView } from './summaryView';

/**
 * Writes a fresh summary of a project for its members, stored and audited. Any person who can see the project may ask (tasks:read);
 * the summary never changes a task. A project the person cannot see is not found. The result carries the generated time formatted in
 * the camp's zone.
 */
export async function generateProjectSummaryAction(projectId: string): Promise<ActionOutcome<ProjectSummaryView>> {
  return runKanbanAction([projectId], async actor => {
    const [summary, clock] = await Promise.all([
      getRuntime().services.projectSummary.generate(actor, projectId),
      campClock(actor),
    ]);

    return toProjectSummaryView(summary, clock);
  });
}
