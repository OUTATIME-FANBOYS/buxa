import type { Priority, Project, Task } from '../types';
import { addDays, iso, today } from '../../dates';
import { USER, type ProjectId } from './ids';

/** Index into a project's default columns: 0 Backlog, 1 To Do, 2 In Progress, 3 In Review, 4 Done. */
export type ColumnSlot = 0 | 1 | 2 | 3 | 4;
type Extras = {
  desc?: string;
  subs?: [title: string, done: boolean][];
  comments?: [authorId: string, body: string][];
  files?: string[];
  /** Days from today the task was created / completed (negative = in the past). */
  created?: number;
  done?: number;
};
export type TaskSpec = {
  project: ProjectId;
  slot: ColumnSlot;
  title: string;
  priority: Priority;
  who: string | undefined;
  start: number | null;
  due: number | null;
  extras: Extras;
};

/** Dates are days from today; null means "not set". */
export interface SpecInput {
  project: ProjectId;
  slot: ColumnSlot;
  title: string;
  priority: Priority;
  who: string | undefined;
  start: number | null;
  due: number | null;
  extras?: Extras;
}

export const spec = ({ extras = {}, ...input }: SpecInput): TaskSpec => ({ ...input, extras });

/** A finished task: `finishedDaysAgo` is negative, and the start/due dates are derived around it. */
export const doneSpec = ({
  project,
  title,
  priority,
  who,
  finishedDaysAgo,
  createdOffset = 5,
}: {
  project: ProjectId;
  title: string;
  priority: Priority;
  who: string;
  finishedDaysAgo: number;
  createdOffset?: number;
}): TaskSpec =>
  spec({
    project,
    slot: 4,
    title,
    priority,
    who,
    start: finishedDaysAgo - 6,
    due: finishedDaysAgo + 1,
    extras: { created: finishedDaysAgo - createdOffset, done: finishedDaysAgo },
  });

export function buildTasks(specs: TaskSpec[], projects: Project[]): Task[] {
  const columnId = (projectId: string, slot: ColumnSlot) => {
    const project = projects.find(p => p.id === projectId);
    const column = project?.columns[slot];
    if (!column) {
      throw new Error(`Seed refers to a missing column ${slot} of project ${projectId}`);
    }

    return column.id;
  };

  return specs.map((s, i) => {
    const created = s.extras.created ?? -(8 + (i % 12));
    const id = 't-' + (i + 1);

    return {
      id,
      projectId: s.project,
      columnId: columnId(s.project, s.slot),
      title: s.title,
      description: s.extras.desc ?? '',
      priority: s.priority,
      assigneeId: s.who,
      start: s.start === null ? undefined : addDays(today(), s.start),
      due: s.due === null ? undefined : addDays(today(), s.due),
      subtasks: (s.extras.subs ?? []).map(([title, done], n) => ({ id: `${id}-sub-${n}`, title, done })),
      comments: (s.extras.comments ?? []).map(([authorId, body], n) => ({
        id: `${id}-com-${n}`,
        authorId,
        body,
        at: iso(-(n + 1), 9 + n),
      })),
      attachments: (s.extras.files ?? []).map((name, n) => ({
        id: `${id}-file-${n}`,
        name,
        size: 184000,
        type: 'application/pdf',
        at: iso(-2),
      })),
      history: [{ id: `${id}-hist`, at: iso(created), actorId: USER.hannah, text: 'created this' }],
      archived: false,
      createdAt: iso(created),
      createdBy: USER.hannah,
      completedAt: s.extras.done !== undefined ? iso(s.extras.done, 16) : undefined,
    };
  });
}
