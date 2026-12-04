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

/** A soft-deleted task or column can be restored for this many days. The purge (migration 0005) removes it after this. */
export const RESTORE_WINDOW_DAYS = 30;
export const EXPIRED_RESTORE = `This was deleted more than ${RESTORE_WINDOW_DAYS} days ago, so it can no longer be restored.`;

/** True when a soft-deleted row is past the restore window. `deletedAt` is an ISO time. */
export function isRestoreExpired(deletedAt: string | null, nowMs: number = Date.now()): boolean {
  return deletedAt !== null && nowMs - Date.parse(deletedAt) > RESTORE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

/** A task's place in its column: its id and its position (manual order). */
export interface Placed {
  id: string;
  position: number;
}

/**
 * Two positions closer than this are a gap too small to split again, so the column is renumbered instead. Positions are floats; each
 * insert between two tasks halves the gap, so after about twenty inserts into the same gap the next midpoint would not be distinct.
 */
export const MIN_GAP = 1e-6;

/** Tasks in their order in the column. Ties (two tasks sharing a position) are broken by id, so the order never depends on the database. */
export function inColumnOrder(tasks: readonly Placed[]): Placed[] {
  return [...tasks].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Where a task goes in its column, given its siblings (the other live tasks of the column): at the end when `beforeId` is null, or
 * before `beforeId`. Returns undefined when `beforeId` is not one of the siblings, so the caller can refuse it.
 *
 * `reassign` is empty for an ordinary placement. When the gap at the spot is too small (or two siblings share a position), it lists
 * the new position of every sibling: the column is renumbered 1..n in its current order, with the placed task in its slot, so
 * every position in the column is distinct afterwards. The caller writes `reassign` and `position` in the same transaction.
 */
export function placeInColumn(
  siblings: readonly Placed[],
  beforeId: string | null,
): { position: number; reassign: Map<string, number> } | undefined {
  const sorted = inColumnOrder(siblings);
  const none = new Map<string, number>();
  if (beforeId === null) {
    const last = sorted[sorted.length - 1];

    return { position: last ? last.position + 1 : 1, reassign: none };
  }
  const at = sorted.findIndex(t => t.id === beforeId);
  if (at < 0) {
    return undefined;
  }
  const next = sorted[at];
  const previous = sorted[at - 1];
  if (!previous) {
    return { position: next.position - 1, reassign: none };
  }
  if (next.position - previous.position >= MIN_GAP) {
    return { position: (previous.position + next.position) / 2, reassign: none };
  }
  const reassign = new Map<string, number>();
  sorted.forEach((t, i) => reassign.set(t.id, i < at ? i + 1 : i + 2));

  return { position: at + 1, reassign };
}

/**
 * The column order after a move: `movingId` placed before `beforeId` (or last when null). `order` is the board's live column ids in
 * their current order. Pure, so both adapters renumber a board the same way.
 */
export function columnOrderAfterMove(order: readonly string[], movingId: string, beforeId: string | null): string[] {
  const rest = order.filter(id => id !== movingId);
  if (beforeId === null) {
    return [...rest, movingId];
  }
  const at = rest.indexOf(beforeId);

  return at < 0 ? [...order] : [...rest.slice(0, at), movingId, ...rest.slice(at)];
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
  /** The column the line names (a column line, or a task moved to or created in a column). The purge scrubs it with the column. */
  columnId?: string;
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
    lines.push({ verb: 'moved', detail: `to ${after.columnName}`, columnId: after.columnId });
  } else if (reordered) {
    lines.push({ verb: 'reordered', detail: '' });
  }

  return lines;
}
