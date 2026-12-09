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
import { FilterBar, ProjectSwitcher } from '@/components/components/kanban';
import { ProjectDialog, ShareProjectDialog } from '@/components/components/kanban/dialogs';
import { emptyFilter, matchesFilter, sortTasks } from '@buxa/shared';
import { diffDays, fmt, today } from '@buxa/shared';
import type { Filter, ViewKind } from '@buxa/shared';
import { useRouter } from 'next/navigation';
import { ROUTES } from '@/config/routes';
import { HEALTH_LABEL, HEALTH_TONE, healthOf, progressOf } from '@buxa/shared';
import { requirePresent } from '@buxa/domain';

export function BoardPage({ boardId }: { boardId?: string }) {
  const router = useRouter();
  const { s, actions, project, projects, kindOf, readOnly, members, myRole } = useStore();
  const { openTask } = useTaskDrawer();
  const [filter, setFilter] = useState<Filter>(emptyFilter);
  const [edit, setEdit] = useState(false);
  const [sharing, setSharing] = useState(false);
  /** The element the share panel opens from: the Share button or the member circles. */
  const [shareFrom, setShareFrom] = useState<HTMLElement | null>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const openShare = (from: HTMLElement) => {
    setShareFrom(from);
    setSharing(true);
  };
  // Only a camp admin or owner manages who is on a project, and only while the camp is open (readOnly covers archived camps too).
  const canManageMembers = !readOnly && (myRole === 'owner' || myRole === 'admin');
  const target = boardId ? s.projects.find(p => p.id === boardId) : project;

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
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              icon="edit"
              aria-label="Edit project"
              onClick={() => setEdit(true)}
            />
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
            <button
              type="button"
              className="avatars"
              aria-label={`${members.length} members. Open sharing`}
              onClick={e => openShare(e.currentTarget)}
            >
              {members.slice(0, 5).map(m => (
                <Avatar key={m.userId} user={m.user} size={24} />
              ))}
            </button>
            <Button
              ref={shareButton}
              variant="ghost"
              size="sm"
              icon="users"
              onClick={() => openShare(shareButton.current ?? document.body)}
            >
              Share
            </Button>
          </div>
        </div>
        <div className="page-actions">
          <Segmented<ViewKind> label="Board view" value={view} onChange={actions.setView} options={options} />
          {!readOnly && (
            <Button variant="primary" size="header" icon="plus" onClick={() => openTask('new', { boardId: target.id })}>
              Add task
            </Button>
          )}
        </div>
      </header>
      <FilterBar filter={filter} setFilter={setFilter} project={target} />
      <div className="view">
        {view === 'board' && (
          <BoardView project={target} tasks={visible} readOnly={readOnly} manual={filter.sort === 'manual'} />
        )}
        {view === 'list' && <ListView tasks={visible} projects={s.projects} readOnly={readOnly} />}
        {view === 'calendar' && <CalendarView tasks={visible} canCreate={!readOnly} newTaskProjectId={target.id} />}
        {view === 'timeline' && <TimelineView tasks={visible} />}
      </div>
      {edit && <ProjectDialog project={target} onClose={() => setEdit(false)} />}
      {sharing && (
        <ShareProjectDialog
          project={target}
          canManage={canManageMembers}
          anchor={shareFrom}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}
