import Link from 'next/link';
import type { AdminTasks, HomeTask } from '@buxa/shared/home/homeData';
import { boardPath, ROUTES } from '@/config/routes';
import { Tag, type TagTone } from '@/components/elements';
import { daysBetween, campDayLabel } from './campDate';

/** The label and tone of a task's due date, from the camp's day. Null when it has no due date. */
function dueTag(task: HomeTask, today: string): { text: string; tone: TagTone } | null {
  if (task.due === null) {
    return null;
  }
  if (task.overdue) {
    const days = daysBetween(task.due, today);

    return { text: `Overdue ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'danger' };
  }
  if (task.dueSoon) {
    const days = daysBetween(today, task.due);

    return { text: `Due in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning' };
  }

  return { text: campDayLabel(task.due), tone: 'neutral' };
}

/**
 * The open tasks on boards the viewer can open: the status counts, the rows (overdue first), and a link to the boards. Counts come from
 * the same visible set as the rows. Renders nothing when there are no open tasks.
 */
export function TasksCard({ tasks, today }: { tasks: AdminTasks | null; today: string }) {
  if (tasks === null || tasks.open === 0) {
    return null;
  }

  return (
    <section className="panel" aria-labelledby="tasks-title">
      <div className="panel-head">
        <h2 id="tasks-title">Tasks</h2>
        <Link className="link" href={ROUTES.boards}>
          Open boards
        </Link>
      </div>
      <div className="buxa:flex buxa:flex-wrap buxa:gap-2">
        <Tag dot={false} tone="neutral" glass>
          To do · {tasks.toDo}
        </Tag>
        <Tag dot={false} tone="info" glass>
          In progress · {tasks.inProgress}
        </Tag>
      </div>
      {tasks.toDo + tasks.inProgress > 0 && (
        <div
          className="buxa:flex buxa:h-1.5 buxa:overflow-hidden buxa:rounded-full buxa:bg-[var(--track)]"
          aria-hidden="true"
        >
          <span
            className="buxa:block buxa:h-full buxa:bg-[var(--f-neutral)]"
            style={{ width: `${(tasks.toDo / (tasks.toDo + tasks.inProgress)) * 100}%` }}
          />
          <span
            className="buxa:block buxa:h-full buxa:bg-[var(--f-info)]"
            style={{ width: `${(tasks.inProgress / (tasks.toDo + tasks.inProgress)) * 100}%` }}
          />
        </div>
      )}
      <ul className="buxa:m-0 buxa:grid buxa:list-none buxa:gap-2 buxa:p-0">
        {tasks.rows.map(task => {
          const due = dueTag(task, today);

          return (
            <li
              key={task.id}
              className="buxa:grid buxa:grid-cols-[minmax(0,1fr)_auto_auto] buxa:items-center buxa:gap-3 buxa:rounded-[var(--r-2)] buxa:border buxa:border-[var(--line)] buxa:px-4 buxa:py-3"
            >
              {task.restricted ? (
                <div>
                  <div>Task hidden</div>
                  <div className="muted small">Mentions a child. Needs child details access.</div>
                  <Tag dot={false} glass tone="neutral">
                    Restricted
                  </Tag>
                </div>
              ) : (
                <div>
                  <Link className="home-row-title" href={boardPath(task.boardId)}>
                    {task.title}
                  </Link>
                  <div className="muted small">{task.boardName}</div>
                </div>
              )}
              {due && (
                <Tag dot={false} glass tone={due.tone}>
                  {due.text}
                </Tag>
              )}
              {task.assigneeId === null ? (
                <span
                  className="buxa:block buxa:size-6 buxa:rounded-full buxa:border buxa:border-dashed buxa:border-[var(--line-strong)]"
                  aria-label="Unassigned"
                />
              ) : (
                <span className="muted small">Assigned</span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="buxa:flex buxa:flex-wrap buxa:items-center buxa:justify-between buxa:gap-x-4 buxa:gap-y-2">
        <p className="muted small buxa:m-0">Shown from boards you can open.</p>
        <Link className="link" href={ROUTES.boards}>
          See all {tasks.open} tasks
        </Link>
      </div>
    </section>
  );
}
