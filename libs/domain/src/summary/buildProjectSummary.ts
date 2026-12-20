import type { SummaryInput, SummaryTask } from './input';
import type { SummaryFact } from './facts';

/*
 * The weekly project summary, built without a model. Counts and lists come from the input only (see input.ts). The same input always
 * gives the same summary, so a test can check every section and every empty state.
 */

export const SUMMARY_AGENT_KEY = 'summary';
export const SUMMARY_AGENT_NAME = 'Summary agent';
/** The window length for "moved" and "due": seven days, counting today. */
export const SUMMARY_WINDOW_DAYS = 7;
/** The column name (any letter case) that means a task is blocked. The board has no labels, so a column is the only marker. */
export const BLOCKED_COLUMN_NAME = 'blocked';

export type SummarySectionKey = 'moved' | 'blocked' | 'due';
export type SummarySectionStatus = 'listed' | 'empty' | 'no-marker';

export interface SummaryItem {
  title: string;
  /** A short plain note: where the task is, or when it moved or is due. */
  note: string;
}

export interface SummarySection {
  key: SummarySectionKey;
  heading: string;
  /** 'listed' has items; 'empty' means there are none; 'no-marker' is the blocked section when the project has no blocked column. */
  status: SummarySectionStatus;
  /** One plain sentence that says what the section holds, including the empty states. */
  line: string;
  items: SummaryItem[];
}

export interface ProjectSummaryBody {
  projectName: string;
  /** The day ranges the sections cover, as the screen shows them (for example "7 Dec – 13 Dec 2026"). */
  periods: { moved: string; due: string };
  /** Marks the summary as agent output. Members see this, and an agent never changes a task. */
  producedBy: { kind: 'agent'; agentKey: string; name: string };
  sections: SummarySection[];
  /**
   * The computed facts the summary's numbers come from, each with the tasks behind it (see facts.ts). Optional: summaries stored
   * before facts existed have none, and their details screen shows no evidence.
   */
  facts?: SummaryFact[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Adds whole days to a 'YYYY-MM-DD' day. Pure calendar arithmetic (UTC), so no time zone can shift it. */
export function addSummaryDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));

  return date.toISOString().slice(0, 10);
}

/** A day as the screen shows it: "3 Jan 2027". Never an ISO date. */
export function formatSummaryDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);

  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * A range of days as the screen shows it. The year is written once when both ends share it ("3 Jan – 27 Feb 2027"), and at both
 * ends when they do not ("30 Dec 2026 – 5 Jan 2027").
 */
export function formatSummaryDayRange(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (fy === ty) {
    return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  }

  return `${formatSummaryDay(from)} – ${formatSummaryDay(to)}`;
}

const isBlockedName = (name: string): boolean => name.trim().toLowerCase() === BLOCKED_COLUMN_NAME;

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/**
 * Builds the summary from the input. Three sections, in this order:
 * - moved: tasks that changed column in the seven days ending today (the activity log's "moved" lines), newest first;
 * - blocked: open tasks in a column named Blocked. A project with no such column gets a line that says so, and no task is guessed;
 * - due: open tasks due in the seven days from today, earliest first.
 */
export function buildProjectSummary(input: SummaryInput): ProjectSummaryBody {
  const { today } = input;
  const movedFrom = addSummaryDays(today, -(SUMMARY_WINDOW_DAYS - 1));
  const dueTo = addSummaryDays(today, SUMMARY_WINDOW_DAYS - 1);

  return {
    projectName: input.projectName,
    periods: {
      moved: formatSummaryDayRange(movedFrom, today),
      due: formatSummaryDayRange(today, dueTo),
    },
    producedBy: { kind: 'agent', agentKey: SUMMARY_AGENT_KEY, name: SUMMARY_AGENT_NAME },
    sections: [movedSection(input, movedFrom), blockedSection(input), dueSection(input, today, dueTo)],
  };
}

function movedSection(input: SummaryInput, from: string): SummarySection {
  const today = input.today;
  const moves = input.moves
    .filter(m => m.movedOn >= from && m.movedOn <= today)
    .sort((a, b) =>
      a.movedOn === b.movedOn ? a.taskTitle.localeCompare(b.taskTitle) : b.movedOn.localeCompare(a.movedOn),
    );
  const items = moves.map(m => ({
    title: m.taskTitle,
    note: `Moved to ${m.toColumn} on ${formatSummaryDay(m.movedOn)}`,
  }));

  return {
    key: 'moved',
    heading: 'What moved',
    status: items.length > 0 ? 'listed' : 'empty',
    line:
      items.length > 0
        ? `${items.length} ${plural(items.length, 'task', 'tasks')} moved column in the last ${SUMMARY_WINDOW_DAYS} days.`
        : `Nothing moved in the last ${SUMMARY_WINDOW_DAYS} days.`,
    items,
  };
}

function blockedSection(input: SummaryInput): SummarySection {
  const blockedNames = input.columns.map(c => c.name).filter(isBlockedName);
  if (blockedNames.length === 0) {
    return {
      key: 'blocked',
      heading: 'What is blocked',
      status: 'no-marker',
      line: 'This project has no Blocked column, so no task is shown as blocked.',
      items: [],
    };
  }

  const blocked = input.tasks
    .filter(t => !t.done && blockedNames.some(n => n === t.columnName))
    .sort((a, b) => a.title.localeCompare(b.title));
  const items = blocked.map(t => ({ title: t.title, note: `In ${t.columnName.trim()}` }));
  const names = [...new Set(blocked.map(t => t.columnName.trim()))].join(', ');

  return {
    key: 'blocked',
    heading: 'What is blocked',
    status: items.length > 0 ? 'listed' : 'empty',
    line:
      items.length > 0
        ? `${items.length} ${plural(items.length, 'task', 'tasks')} in ${names}.`
        : 'Nothing is blocked right now.',
    items,
  };
}

function dueSection(input: SummaryInput, from: string, to: string): SummarySection {
  const due = input.tasks
    .filter(
      (t): t is SummaryTask & { dueOn: string } => !t.done && t.dueOn !== null && t.dueOn >= from && t.dueOn <= to,
    )
    .sort((a, b) => (a.dueOn === b.dueOn ? a.title.localeCompare(b.title) : a.dueOn.localeCompare(b.dueOn)));
  const items = due.map(t => ({ title: t.title, note: `Due ${formatSummaryDay(t.dueOn)}, in ${t.columnName}` }));

  return {
    key: 'due',
    heading: 'What is due',
    status: items.length > 0 ? 'listed' : 'empty',
    line:
      items.length > 0
        ? `${items.length} ${plural(items.length, 'task', 'tasks')} due in the next ${SUMMARY_WINDOW_DAYS} days.`
        : `Nothing is due in the next ${SUMMARY_WINDOW_DAYS} days.`,
    items,
  };
}
