import type { ColumnKind, Priority } from '@buxa/contracts';

/*
 * The staff board's rules that both adapters must apply the same way: the default columns of a new board, where a task lands in a
 * column, the done/completedAt invariant, and the words of each activity line. Pure, so the in-memory and Postgres adapters share
 * one copy. They mirror layers/shared/src/kanban/domain.ts (the browser's rules), so the screens keep their behaviour.
 */

/** The five columns a new board starts with (the browser's defaultColumns). */
export const DEFAULT_COLUMNS: ReadonlyArray<{ name: string; kind: ColumnKind }> = [
  { name: 'Backlog', kind: 'open' },
  { name: 'To Do', kind: 'open' },
  { name: 'In Progress', kind: 'active' },
  { name: 'In Review', kind: 'active' },
  { name: 'Done', kind: 'done' },
];

/** How many activity lines a board shows, newest first. */
export const ACTIVITY_LIMIT = 200;

/** A task's place in its column: its id and its position (manual order). */
export interface Placed {
  id: string;
  position: number;
}

/**
 * The position for a task that goes before `beforeId` among `siblings` (the other tasks in its column), or at the end when
 * `beforeId` is null. Returns undefined when `beforeId` is not one of the siblings, so the caller can refuse it.
 */
export function positionFor(siblings: readonly Placed[], beforeId: string | null): number | undefined {
  const sorted = [...siblings].sort((a, b) => a.position - b.position);
  if (beforeId === null) {
    const last = sorted[sorted.length - 1];

    return last ? last.position + 1 : 1;
  }
  const at = sorted.findIndex(t => t.id === beforeId);
  if (at < 0) {
    return undefined;
  }
  const next = sorted[at];
  const previous = sorted[at - 1];

  return previous ? (previous.position + next.position) / 2 : next.position - 1;
}

/** A task in a done column has completedAt; any other column clears it. An existing completedAt is kept while the task stays done. */
export function completedAtFor(kind: ColumnKind, existing: string | null, now: string): string | null {
  return kind === 'done' ? (existing ?? now) : null;
}

/** The fields of a task that an activity line can describe. */
export interface TaskFields {
  title: string;
  description: string;
  priority: Priority;
  assigneeId: string | null;
  start: string | null;
  due: string | null;
  archived: boolean;
  columnId: string;
  columnName: string;
}

/** One line for the board's activity log: a verb and an optional detail. */
export interface ActivityLine {
  verb: string;
  detail: string;
}

/**
 * The activity lines for the change from `before` to `after`, one per field that changed. `reordered` is true when the task was
 * placed in its column without changing column (a drag within the column). The comment text is never logged, only that it exists.
 */
export function describeTaskChanges(before: TaskFields, after: TaskFields, reordered: boolean): ActivityLine[] {
  const lines: ActivityLine[] = [];
  if (before.title !== after.title) {
    lines.push({ verb: 'renamed', detail: `from “${before.title}”` });
  }
  if (before.description !== after.description) {
    lines.push({ verb: 'edited the description of', detail: '' });
  }
  if (before.priority !== after.priority) {
    lines.push({ verb: 'set the priority of', detail: after.priority });
  }
  if (before.assigneeId !== after.assigneeId) {
    lines.push({ verb: after.assigneeId ? 'assigned' : 'unassigned', detail: '' });
  }
  if (before.start !== after.start || before.due !== after.due) {
    lines.push({ verb: 'changed the dates of', detail: '' });
  }
  if (before.archived !== after.archived) {
    lines.push({ verb: after.archived ? 'archived' : 'restored', detail: '' });
  }
  if (before.columnId !== after.columnId) {
    lines.push({ verb: 'moved', detail: `to ${after.columnName}` });
  } else if (reordered) {
    lines.push({ verb: 'reordered', detail: '' });
  }

  return lines;
}
