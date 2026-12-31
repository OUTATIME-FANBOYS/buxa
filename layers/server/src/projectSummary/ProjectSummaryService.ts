import type { Actor } from '@buxa/domain';
import { buildProjectSummary, computeSummaryFacts, SUMMARY_AGENT_KEY } from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { notFound } from '../shared/http/errors';
import type { ProjectSummaryRepository, StoredProjectSummary } from './ProjectSummaryRepository';

/** How many past summaries a project shows. The latest is first. */
const SUMMARY_LIST_LIMIT = 20;

export interface ProjectSummaryService {
  /** Writes a fresh summary of a project now, stores it and audits the request. Needs tasks:update and project visibility. */
  generate(actor: Actor, projectId: string): Promise<StoredProjectSummary>;
  /** The project's summaries, newest first. A project the person cannot see is not found. */
  list(actor: Actor, projectId: string): Promise<StoredProjectSummary[]>;
}

/**
 * The project summary agent's service. It reads only the narrow input the repository returns, builds the summary with the pure
 * builder (no model call), and stores it. It never changes a task: the agent has no write path to tasks.
 */
export function createProjectSummaryService(deps: { repo: ProjectSummaryRepository }): ProjectSummaryService {
  const { repo } = deps;

  return {
    async generate(actor, projectId) {
      // A summary is stored, so asking for one is a write: read-only access and archived camps are refused.
      assertAllowed(actor, 'tasks:update');
      const input = await repo.readInput(actor, projectId);
      if (!input) {
        throw notFound('Project not found');
      }
      const stored = await repo.store(actor, {
        projectId,
        agentKey: SUMMARY_AGENT_KEY,
        body: { ...buildProjectSummary(input), facts: computeSummaryFacts(input) },
      });
      if (!stored) {
        throw notFound('Project not found');
      }

      return stored;
    },

    async list(actor, projectId) {
      assertAllowed(actor, 'tasks:read');
      if (!(await repo.isVisible(actor, projectId))) {
        throw notFound('Project not found');
      }

      return repo.list(actor, projectId, SUMMARY_LIST_LIMIT);
    },
  };
}
