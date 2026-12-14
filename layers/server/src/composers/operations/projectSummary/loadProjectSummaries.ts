'use server';

import type { Loaded } from '../classes/load';
import type { StoredProjectSummary } from '../../../projectSummary/ProjectSummaryRepository';
import { getRuntime } from '../../../shared/runtime';
import { loadKanban } from '../kanban/loadKanban';

/** The project's stored summaries, newest first. Not found when the project is not visible to the person. */
export async function loadProjectSummaries(projectId: string): Promise<Loaded<StoredProjectSummary[]>> {
  return loadKanban([projectId], actor => getRuntime().services.projectSummary.list(actor, projectId));
}
