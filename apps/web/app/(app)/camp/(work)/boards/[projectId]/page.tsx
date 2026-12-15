import type { Metadata } from 'next';
import { BoardRoutePage } from '@/components/views/kanban';
import { ProjectSummaryPanel } from '@/components/components/kanban';
import { loadProjectSummaries } from '@/actions/kanban';

export const metadata: Metadata = { title: 'Board' };

/**
 * The board of one project: its board, list, calendar and timeline views. The board is read from the database by the work area.
 * Below it, the project's summary (the latest stored one). A project the person cannot see shows no summary.
 */
export default async function Page(props: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await props.params;
  const summaries = await loadProjectSummaries(projectId);

  return (
    <>
      <BoardRoutePage boardId={projectId} />
      {summaries.ok && <ProjectSummaryPanel projectId={projectId} initial={summaries.value} />}
    </>
  );
}
