import Link from 'next/link';
import type { AdminTasks, HomeTask } from '@buxa/shared/home/homeData';
import { boardPath, ROUTES } from '@/config/routes';
import { Pill } from '@/components/elements';
import { daysBetween, campDayLabel } from './campDate';

/** The label and tone of a task's due date, from the camp's day. Null when it has no due date. */
function dueTag(task: HomeTask, today: string): { text: string; tone: 'crit' | 'warn' | 'neutral' } | null {
  if (task.due === null) {
    return null;
  }
  if (task.overdue) {
    const days = daysBetween(task.due, today);

    return { text: `Overdue ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'crit' };
  }
  if (task.dueSoon) {
    const days = daysBetween(today, task.due);

    return { text: `Due in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warn' };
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
      <div className="home-tags">
        <Pill tone="neutral" size="sm">
          To do · {tasks.toDo}
        </Pill>
        <Pill tone="info" size="sm">
          In progress · {tasks.inProgress}
        </Pill>
      </div>
      <ul className="plain-list">
        {tasks.rows.map(task => {
          const due = dueTag(task, today);

          return (
            <li key={task.id} className="home-task-row">
              {task.restricted ? (
                <div>
                  <div>Task hidden</div>
                  <div className="muted small">Mentions a child. Needs child details access.</div>
                  <Pill tone="neutral" size="sm">
                    Restricted
                  </Pill>
                </div>
              ) : (
                <div>
                  <Link className="link" href={boardPath(task.boardId)}>
                    {task.title}
                  </Link>
                  <div className="muted small">{task.boardName}</div>
                </div>
              )}
              {due && (
                <Pill tone={due.tone} size="sm">
                  {due.text}
                </Pill>
              )}
              {task.assigneeId === null ? (
                <span className="home-assignee-empty" aria-label="Unassigned" />
              ) : (
                <span className="muted small">Assigned</span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="home-task-footer">
        <p className="muted small">Shown from boards you can open.</p>
        <Link className="link" href={ROUTES.boards}>
          See all {tasks.open} tasks
        </Link>
      </div>
    </section>
  );
}
