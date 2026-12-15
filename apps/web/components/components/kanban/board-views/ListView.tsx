'use client';

import { PriorityMark } from '@/components/elements';
import { useMemo, useState } from 'react';
import type { Project, Task } from '@buxa/shared';
import { useStore } from '@buxa/middleware/providers/providers';
import { useTaskDrawer } from '@buxa/middleware/providers/providers';
import { Avatar } from '@/components/elements';
import { Empty } from '@/components/components';
import { KanbanStatusPill } from '@/components/components/kanban/KanbanStatusPill';
import { Checkbox, Icon, Button } from '@/components/atoms';
import { DueChip } from '@/components/components/kanban/board';
import { PRIORITY_RANK, subtaskProgress } from '@buxa/shared';

type SortKey = 'title' | 'status' | 'priority' | 'assignee' | 'due';
/** No sort yet (`null`), or one column in one direction: the two can only be set together. */
type Sort = { key: SortKey; dir: 1 | -1 } | null;

/**
 * A table of tasks. `isReadOnly` is asked per task, because the list can span projects (My tasks), and the person may change some of
 * them and not others. A read-only task has its done box disabled.
 */
export function ListView({
  tasks,
  projects,
  isReadOnly,
  showProject = false,
}: {
  tasks: Task[];
  projects: Project[];
  isReadOnly: (task: Task) => boolean;
  showProject?: boolean;
}) {
  const { actions, userById, kindOf } = useStore();
  const { openTask } = useTaskDrawer();
  const [sort, setSort] = useState<Sort>(null);
  const colOf = (t: Task) => projects.find(p => p.id === t.boardId)?.columns.find(c => c.id === t.columnId);
  const colName = (t: Task) => colOf(t)?.name ?? '';
  const rows = useMemo(() => {
    if (!sort) {
      return tasks;
    }
    const { key, dir } = sort;
    const val = (t: Task): string | number =>
      key === 'title'
        ? t.title.toLowerCase()
        : key === 'status'
          ? colName(t)
          : key === 'priority'
            ? PRIORITY_RANK[t.priority]
            : key === 'assignee'
              ? (userById(t.assigneeId)?.name ?? '~')
              : (t.due ?? '9999');

    return [...tasks].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, sort]);
  const toggleSort = (k: SortKey) =>
    setSort(s => (s?.key === k ? { key: k, dir: s.dir === 1 ? -1 : 1 } : { key: k, dir: 1 }));
  const th = (k: SortKey, label: string, cls = '') => (
    <th className={cls} aria-sort={sort?.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <Button variant="ghost" size="sm" onClick={() => toggleSort(k)}>
        {label}
        {sort?.key === k && <Icon name="down" size={12} className={sort.dir === 1 ? '' : 'flip'} />}
      </Button>
    </th>
  );
  if (!rows.length) {
    return <Empty icon="search" title="No tasks to show" body="Try clearing a filter or add a new task." />;
  }

  return (
    <div className="table-wrap">
      <table className={showProject ? 'table task-table' : 'table'}>
        <thead>
          <tr>
            <th className="c-check">
              <span className="sr-only">Complete</span>
            </th>
            {th('title', 'Task')}
            {th('status', 'Status', 'c-status')}
            {th('priority', 'Priority', 'c-prio')}
            {th('assignee', 'Assignee', 'c-who')}
            {th('due', 'Due', 'c-due')}
          </tr>
        </thead>
        <tbody>
          {rows.map(t => {
            const kind = kindOf(t);
            const column = colOf(t);
            const proj = projects.find(p => p.id === t.boardId);
            const sp = subtaskProgress(t);
            if (!proj) {
              return null;
            }
            const done = proj.columns.find(c => c.kind === 'done');
            const first = proj.columns.find(c => c.kind === 'open') ?? proj.columns[0];

            return (
              <tr key={t.id} className={t.archived ? 'is-archived' : ''}>
                <td className="c-check">
                  <Checkbox
                    isSelected={kind === 'done'}
                    isDisabled={isReadOnly(t) || !done}
                    onChange={() => {
                      const to = kind === 'done' ? first : done;
                      if (to) {
                        void actions.moveTask(t, to.id, null);
                      }
                    }}
                  >
                    <span className="sr-only">{`Mark “${t.title}” ${kind === 'done' ? 'not done' : 'done'}`}</span>
                  </Checkbox>
                </td>
                <td>
                  <Button variant="ghost" size="sm" className="row-title" onClick={() => openTask(t.id)}>
                    {t.title}
                  </Button>
                  <div className="row-sub">
                    {showProject && <span className="muted small">{proj.name}</span>}
                    {sp.total > 0 && (
                      <span className="meta buxa:inline-flex buxa:items-center buxa:gap-[3px] buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
                        <Icon name="check" size={12} />
                        {sp.done}/{sp.total}
                      </span>
                    )}
                  </div>
                </td>
                <td className="c-status">{column && <KanbanStatusPill column={column} />}</td>
                <td className="c-prio">
                  <PriorityMark priority={t.priority} label />
                </td>
                <td className="c-who">
                  <span className="who">
                    <Avatar user={userById(t.assigneeId)} size={22} />
                    <span>{userById(t.assigneeId)?.name ?? 'Unassigned'}</span>
                  </span>
                </td>
                <td className="c-due">
                  <DueChip due={t.due} kind={kind} />
                  {!t.due && <span className="muted">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
