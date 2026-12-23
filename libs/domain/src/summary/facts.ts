import { addSummaryDays, formatSummaryDay, SUMMARY_WINDOW_DAYS } from './buildProjectSummary';
import type { SummaryInput, SummaryTask } from './input';

/*
 * The numbers a summary states, computed here in code. The model (when one is added) only phrases and ranks these facts; it never
 * counts. Each fact keeps the tasks behind its number, so a member can check it on the details screen.
 *
 * Only tasks the asker can see reach this function (the repository reads them under row-level security), and only titles, columns,
 * days and activity lines are used. Nothing here reads a description, a comment, a subtask or anything about a child.
 */

export type SummaryFactKey = 'overdue' | 'completion-this-week' | 'completion-last-week' | 'days-in-column' | 'moves';

/** One task behind a fact: its title, and a plain note of the detail that the fact counts. */
export interface SummaryFactTask {
  title: string;
  detail: string;
}

export interface SummaryFact {
  key: SummaryFactKey;
  /** What the fact measures, in a few words (for example "Completion, this week"). */
  label: string;
  /** The number, written out (for example "2 of 5 done (40%)"). Computed here, never by the model. */
  value: string;
  /** The first tasks behind the number, at most EVIDENCE_LIST_LIMIT. The stored summary has a size cap, so the list is bounded. */
  tasks: SummaryFactTask[];
  /** How many tasks sit behind the number in all. When it is more than `tasks.length`, the details screen says so. */
  total: number;
}

/** The most tasks one fact lists as evidence. Its `value` still counts every task. */
export const EVIDENCE_LIST_LIMIT = 10;

/** Whole days from one 'YYYY-MM-DD' day to another. Negative when `to` is earlier. Pure calendar arithmetic (UTC). */
export function daysBetween(from: string, to: string): number {
  const ms = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);

    return Date.UTC(y, m - 1, d);
  };

  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/** Lists at most EVIDENCE_LIST_LIMIT rows as evidence, and keeps the full count. */
function evidence<T>(rows: readonly T[], toTask: (row: T) => SummaryFactTask): Pick<SummaryFact, 'tasks' | 'total'> {
  return { total: rows.length, tasks: rows.slice(0, EVIDENCE_LIST_LIMIT).map(toTask) };
}

function isOpen(task: SummaryTask): boolean {
  return !task.done;
}

/** Open tasks whose due day is before today, earliest due first. */
function overdueFact(input: SummaryInput): SummaryFact {
  const late = input.tasks
    .filter(t => isOpen(t) && t.dueOn !== null && t.dueOn < input.today)
    .sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? ''));

  return {
    key: 'overdue',
    label: 'Overdue',
    value: `${late.length} ${late.length === 1 ? 'task' : 'tasks'} overdue`,
    ...evidence(late, t => ({
      title: t.title,
      detail: `due ${formatSummaryDay(t.dueOn ?? '')}, in ${t.columnName}`,
    })),
  };
}

/**
 * Of the tasks due in a window of days, how many are finished now. The window is the seven days ending `to`.
 * A window with no due tasks has no percentage, and the value says so rather than showing 0%.
 */
function completionFact(
  input: SummaryInput,
  key: 'completion-this-week' | 'completion-last-week',
  from: string,
  to: string,
): SummaryFact {
  const due = input.tasks.filter(t => t.dueOn !== null && t.dueOn >= from && t.dueOn <= to);
  const done = due.filter(t => t.done).length;
  const label = key === 'completion-this-week' ? 'Completion, this week' : 'Completion, last week';
  const value =
    due.length === 0
      ? 'No tasks were due'
      : `${done} of ${due.length} done (${Math.round((done / due.length) * 100)}%)`;

  return {
    key,
    label,
    value,
    ...evidence(due, t => ({
      title: t.title,
      detail: `due ${formatSummaryDay(t.dueOn ?? '')}, ${t.done ? 'done' : 'not done'}`,
    })),
  };
}

/** How long each open task has been in its current column, longest first. Tasks with no known start day are left out. */
function daysInColumnFact(input: SummaryInput): SummaryFact {
  const aged = input.tasks
    .flatMap(t => (isOpen(t) && t.columnSince ? [{ task: t, days: daysBetween(t.columnSince, input.today) }] : []))
    .sort((a, b) => b.days - a.days);
  const longest = aged[0];

  return {
    key: 'days-in-column',
    label: 'Days in column',
    value: longest
      ? `Longest: ${longest.days} ${longest.days === 1 ? 'day' : 'days'} in ${longest.task.columnName}`
      : 'No open tasks',
    ...evidence(aged, ({ task, days }) => ({
      title: task.title,
      detail: `${days} ${days === 1 ? 'day' : 'days'} in ${task.columnName}`,
    })),
  };
}

/** Every move in the activity window. The log records the column a task moved to, not the one it left. */
function movesFact(input: SummaryInput): SummaryFact {
  const count = input.moves.length;

  return {
    key: 'moves',
    label: `Moves, last ${SUMMARY_WINDOW_DAYS} days`,
    value: `${count} ${count === 1 ? 'move' : 'moves'}`,
    ...evidence(input.moves, m => ({
      title: m.taskTitle,
      detail: `to ${m.toColumn} on ${formatSummaryDay(m.movedOn)}`,
    })),
  };
}

/** Every fact a summary states, in a fixed order. The model may rank them, but it only sees these computed values. */
export function computeSummaryFacts(input: SummaryInput): SummaryFact[] {
  const { today } = input;
  const thisWeekFrom = addSummaryDays(today, -(SUMMARY_WINDOW_DAYS - 1));
  const lastWeekTo = addSummaryDays(today, -SUMMARY_WINDOW_DAYS);
  const lastWeekFrom = addSummaryDays(lastWeekTo, -(SUMMARY_WINDOW_DAYS - 1));

  return [
    overdueFact(input),
    completionFact(input, 'completion-this-week', thisWeekFrom, today),
    completionFact(input, 'completion-last-week', lastWeekFrom, lastWeekTo),
    daysInColumnFact(input),
    movesFact(input),
  ];
}
