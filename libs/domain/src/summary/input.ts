/**
 * What the project summary agent may read. Nothing else.
 *
 * The summary is built from task titles, columns, due dates and activity lines only (docs/agents/AI-AGENTS.md, Work section). These
 * types are the whole of that input. The database query in layers/server/src/projectSummary returns exactly these fields, so a
 * description, a comment, a subtask or anything about a child, a registration or a mention has no field to land in. Do not add a
 * field here without changing that rule in the spec first.
 *
 * Dates are camp-local days as 'YYYY-MM-DD' text. `today` is the camp's local day when the summary is generated.
 */

/** A column of the project, by name only. Used to find the column that means "blocked". */
export interface SummaryColumn {
  name: string;
}

/** One open or closed task: its title, the column it sits in, its due day, and whether it is finished. */
export interface SummaryTask {
  title: string;
  columnName: string;
  /** The day the task is due, or null when it has no due day. */
  dueOn: string | null;
  /** True when the task is finished (completed, or in a column of kind 'done'). Finished tasks are never listed as blocked or due. */
  done: boolean;
  /**
   * The camp-local day the task entered its current column: its latest move into that column, or the day it was created when it
   * was never moved. Omitted when the caller did not read it; days-in-column evidence then leaves the task out.
   */
  columnSince?: string | null;
}

/** One line of the activity log for a task moving to a column. */
export interface SummaryMove {
  /** The camp-local day of the move. */
  movedOn: string;
  taskTitle: string;
  /** The column the task moved to. */
  toColumn: string;
}

export interface SummaryInput {
  projectName: string;
  /** The camp-local day the summary is written for. The windows are counted from it. */
  today: string;
  columns: readonly SummaryColumn[];
  tasks: readonly SummaryTask[];
  moves: readonly SummaryMove[];
}
