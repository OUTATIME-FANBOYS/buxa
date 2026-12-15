import type { Actor, ProjectSummaryBody, SummaryInput } from '@buxa/domain';

/** A stored summary as the screen reads it. `generatedAt` is an ISO instant; the screen formats it. */
export interface StoredProjectSummary {
  id: string;
  projectId: string;
  agentKey: string;
  generatedAt: string;
  /** The person who asked for it. Null when that person's account has been removed. */
  generatedBy: string | null;
  body: ProjectSummaryBody;
}

export interface NewProjectSummary {
  projectId: string;
  agentKey: string;
  body: ProjectSummaryBody;
}

/**
 * Storage for project summaries. Every method runs as the signed-in person, so row-level security limits it to the projects that
 * person can see (migration 0026). A project the person cannot see is `null` from readInput and from store.
 */
export interface ProjectSummaryRepository {
  /** The narrow input the summary agent may read (titles, columns, due days, activity lines), or null when the project is not visible. */
  readInput(actor: Actor, projectId: string): Promise<SummaryInput | null>;
  /** Whether the person can see the project (the board's own visibility). */
  isVisible(actor: Actor, projectId: string): Promise<boolean>;
  /** Stores one summary and writes its audit row in the same transaction. Null when the project is not visible. */
  store(actor: Actor, summary: NewProjectSummary): Promise<StoredProjectSummary | null>;
  /** The most recent summaries of a project, newest first. */
  list(actor: Actor, projectId: string, limit: number): Promise<StoredProjectSummary[]>;
}
