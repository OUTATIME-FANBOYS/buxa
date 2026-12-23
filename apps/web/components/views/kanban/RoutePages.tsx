'use client';

import type { AssistantSettingsView } from '@/components/components/assistant';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { HomeData } from '@buxa/shared/home/homeData';
import type { ProjectSummaryView } from '@buxa/server/composers/projectSummary/summaryView';
import { ROUTES, boardPath } from '@/config/routes';
import { Empty } from '@/components/components';
import { useStore } from '@buxa/middleware/providers/providers';
import { BoardPage } from './BoardPage';
import { Dashboard } from './Dashboard';
import { MyTasks } from './MyTasks';
import { Projects } from './Projects';
import { Reports } from './Reports';
import { Settings, type SettingsCamp } from './Settings';
import type { ArchivedCamp } from '@/actions/camp';
import { WorkspaceCalendar } from './WorkspaceCalendar';
import { Button } from '@/components/atoms';

/** Home: the signed-in person's home screen (admin or plain camp), shaped by the server. */
export function HomePage({ data }: { data: HomeData }) {
  return <Dashboard data={data} />;
}

export function TasksPage() {
  return <MyTasks />;
}

export function ProjectsPage() {
  return <Projects />;
}

/** /camp/boards: opens the selected project's board, or the first one. */
export function BoardsPage() {
  const router = useRouter();
  const { projects, project } = useStore();
  const target = project ?? projects[0];
  useEffect(() => {
    if (target) router.replace(boardPath(target.id));
  }, [target?.id, router]); // eslint-disable-line
  if (target) {
    return (
      <p className="muted" role="status" style={{ padding: 24 }}>
        Opening board…
      </p>
    );
  }

  return (
    <Empty
      icon="folder"
      title="No projects yet"
      body="Create a project to get your first board."
      action={
        <Button variant="primary" href={ROUTES.projects}>
          Go to projects
        </Button>
      }
    />
  );
}

export function BoardRoutePage({ boardId, summaries }: { boardId: string; summaries?: readonly ProjectSummaryView[] }) {
  return <BoardPage boardId={boardId} summaries={summaries} />;
}

export function CalendarPage() {
  return <WorkspaceCalendar />;
}

export function ReportsPage() {
  return <Reports />;
}

export function SettingsPage({
  camp,
  archivedCamps,
  assistant,
}: {
  camp?: SettingsCamp;
  archivedCamps?: readonly ArchivedCamp[];
  assistant?: AssistantSettingsView | null;
}) {
  return <Settings camp={camp} archivedCamps={archivedCamps} assistant={assistant} />;
}
