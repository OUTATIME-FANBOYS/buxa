'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTaskDrawer } from '@buxa/middleware/providers/providers';
import { useStore } from '@buxa/middleware/providers/providers';
import { Avatar } from '@/components/elements';
import { Button } from '@/components/atoms';
import { Empty } from '@/components/components';
import { Progress } from '@/components/elements';
import { Segmented } from '@/components/elements';
import { Pill } from '@/components/elements';
import { BoardView } from '@/components/components/kanban/board';
import { CalendarView } from '@/components/components/kanban/board-views';
import { ListView } from '@/components/components/kanban/board-views';
import { TimelineView } from '@/components/components/kanban/board-views';
import { FilterBar, ProjectSummaryButton, ProjectSwitcher } from '@/components/components/kanban';
import type { ProjectSummaryView } from '@buxa/server/composers/projectSummary/summaryView';
import { ProjectDialog, ShareProjectDialog } from '@/components/components/kanban/dialogs';
import { emptyFilter, matchesFilter, sortTasks } from '@buxa/shared';
import { diffDays, fmt, today } from '@buxa/shared';
import type { Filter, ViewKind } from '@buxa/shared';
import { useRouter } from 'next/navigation';
import { ROUTES } from '@/config/routes';
import { HEALTH_LABEL, HEALTH_TONE, healthOf, progressOf } from '@buxa/shared';
import { requirePresent } from '@buxa/domain';

export function BoardPage({
  boardId,
  summaries,
}: {
  boardId?: string;
  /** The project's stored summaries, newest first. Absent when the person cannot see the project's summary. */
  summaries?: readonly ProjectSummaryView[];
}) {
  const router = useRouter();
  const { s, actions, project, projects, kindOf, members, archived, canEditProject, canManageBoards } = useStore();
  const { openTask } = useTaskDrawer();
  const [filter, setFilter] = useState<Filter>(emptyFilter);
  const [edit, setEdit] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const openShare = () => setSharing(true);
  const target = boardId ? s.projects.find(p => p.id === boardId) : project;
  // What the person may change on this project: its tasks follow the project's access (or the camp role for a camp admin or owner),
  // and its settings, members and columns follow the camp role alone. An archived camp allows neither (see the store).
  const canEdit = canEditProject(target?.id);

  useEffect(() => {
    if (target && target.id !== s.ui.boardId) {
      actions.selectBoard(target.id);
    }
  }, [target?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- select only when the project id changes; adding the store deps would re-select on every edit
  useEffect(() => {
    setFilter(emptyFilter);
  }, [target?.id]);

  const all = useMemo(() => s.tasks.filter(t => t.boardId === target?.id), [s.tasks, target?.id]);
  const visible = useMemo(
    () =>
      sortTasks(
        all.filter(t => matchesFilter(t, filter, kindOf(t))),
        filter.sort,
      ),
    [all, filter, kindOf],
  );

  if (boardId && !target) {
    return (
      <Empty
        icon="alert"
        title="That project doesn’t exist"
        body="It may have been deleted."
        action={<Button onClick={() => router.push(ROUTES.projects)}>Back to projects</Button>}
      />
    );
  }
  if (!target) {
    return (
      <Empty
        icon="folder"
        title="No projects yet"
        body="Create a project to get your first board."
        action={
          <Button variant="primary" onClick={() => router.push(ROUTES.projects)}>
            Go to projects
          </Button>
        }
      />
    );
  }

  const pr = progressOf(all, kindOf);
  const { done, total: liveCount, pct } = pr;
  const health = healthOf(pr, target.deadline);
  const view = s.ui.view;
  const left = target.deadline ? diffDays(target.deadline, today()) : null;
  const options: { value: ViewKind; label: string; icon: string }[] = [
    { value: 'board', label: 'Board', icon: 'kanban' },
    { value: 'list', label: 'List', icon: 'list' },
    { value: 'calendar', label: 'Calendar', icon: 'calendar' },
    { value: 'timeline', label: 'Timeline', icon: 'timeline' },
  ];

  return (
    <div className="page page-board">
      <header className="page-head">
        <div className="page-title">
          <div className="page-title-row">
            <h1>{target.name}</h1>
            <ProjectSwitcher projects={projects} current={target} />
            {canManageBoards && (
              <Button
                variant="ghost"
                size="sm"
                className="button-reveal"
                icon="edit"
                aria-label="Edit project"
                onClick={() => setEdit(true)}
              >
                <span className="button-reveal__label">Edit</span>
              </Button>
            )}
            {target && summaries && <ProjectSummaryButton projectId={target.id} initial={summaries} />}
          </div>
          {target.description && <p className="muted clamp">{target.description}</p>}
          <div className="proj-meta">
            <Pill tone={HEALTH_TONE[health]}>{HEALTH_LABEL[health]}</Pill>
            <div className="proj-progress">
              <Progress value={pct} tone={HEALTH_TONE[health]} label="Project completion" />
              <span className="small">
                <strong>{Math.round(pct)}%</strong> complete · {done} of {liveCount} tasks
              </span>
            </div>
            {left !== null && (
              <span className={`small ${left < 0 ? 'text-crit' : 'muted'}`}>
                {left < 0
                  ? `Deadline passed ${-left}d ago`
                  : left === 0
                    ? 'Due today'
                    : `${left} days to ${fmt(requirePresent(target.deadline, 'target.deadline'))}`}
              </span>
            )}
            <div className="proj-people">
              <button
                type="button"
                className="avatars"
                aria-label={`${members.length} members. Open sharing`}
                onClick={openShare}
              >
                {members.slice(0, 5).map(m => (
                  <Avatar key={m.userId} user={m.user} size={24} />
                ))}
                {members.length > 5 && <span className="avatar avatar-more">+{members.length - 5}</span>}
              </button>
              <Button ref={shareButton} variant="ghost" size="sm" icon="users" onClick={() => openShare()}>
                Share
              </Button>
            </div>
          </div>
        </div>
        <div className="page-actions">
          <Segmented<ViewKind> label="Board view" value={view} onChange={actions.setView} options={options} />
          {canEdit && (
            <Button
              variant="primary"
              size="header"
              className="button-reveal"
              icon="plus"
              aria-label="Add task"
              onClick={() => openTask('new', { boardId: target.id })}
            >
              <span className="button-reveal__label">Add task</span>
            </Button>
          )}
        </div>
      </header>
      {!canEdit && !archived && <p className="muted small">You can view this project but not change it.</p>}
      <FilterBar filter={filter} setFilter={setFilter} project={target} />
      <div className="view">
        {view === 'board' && (
          <BoardView project={target} tasks={visible} readOnly={!canEdit} manual={filter.sort === 'manual'} />
        )}
        {view === 'list' && <ListView tasks={visible} projects={s.projects} isReadOnly={() => !canEdit} />}
        {view === 'calendar' && <CalendarView tasks={visible} canCreate={canEdit} newTaskProjectId={target.id} />}
        {view === 'timeline' && <TimelineView tasks={visible} />}
      </div>
      {edit && canManageBoards && <ProjectDialog project={target} onClose={() => setEdit(false)} />}
      {sharing && (
        <ShareProjectDialog
          project={target}
          canManage={canManageBoards}
          anchor={shareButton.current}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}
