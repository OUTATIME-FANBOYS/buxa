import type { Metadata } from 'next';
import { BoardRoutePage } from '@/components/views/kanban';
import { loadProjectSummaries } from '@/actions/kanban';

export const metadata: Metadata = { title: 'Board' };

/**
 * The board of one project: its board, list, calendar and timeline views. The board is read from the database by the work area.
 * The header carries the project's summary button, which opens the latest stored summary. A project the person cannot see gets no
 * summary button.
 */
export default async function Page(props: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await props.params;
  const summaries = await loadProjectSummaries(projectId);

  return <BoardRoutePage boardId={projectId} summaries={summaries.ok ? summaries.value : undefined} />;
}
