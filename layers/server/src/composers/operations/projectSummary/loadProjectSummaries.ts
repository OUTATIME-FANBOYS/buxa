'use server';

import type { Loaded } from '../classes/load';
import { getRuntime } from '../../../shared/runtime';
import { loadKanban } from '../kanban/loadKanban';
import { campClock } from '../attendance/campActor';
import { toProjectSummaryView, type ProjectSummaryView } from './summaryView';

/** The project's stored summaries, newest first, with each generated time in the camp's zone. Not found when the project is not visible to the person. */
export async function loadProjectSummaries(projectId: string): Promise<Loaded<ProjectSummaryView[]>> {
  return loadKanban([projectId], async actor => {
    const [summaries, clock] = await Promise.all([
      getRuntime().services.projectSummary.list(actor, projectId),
      campClock(actor),
    ]);

    return summaries.map(summary => toProjectSummaryView(summary, clock));
  });
}
