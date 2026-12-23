import { HIDDEN_TITLE } from '../kanban/presentTask';
import type { KanbanService } from '../kanban/KanbanService';
import type { ToolContext } from './tools';

/** What the read and change tools share. */

/** A service said no in a way the person should read (not a permission refusal, which arrives as a 403). */
export class AssistantToolError extends Error {}

/** Unwraps a service Outcome: a failure becomes a tool error with the message the screen would show. */
export function unwrap<T>(outcome: { ok: true; value: T } | { ok: false; failure: { message: string } }): T {
  if (outcome.ok) {
    return outcome.value;
  }
  throw new AssistantToolError(outcome.failure.message);
}

/** Every task on every board the person can read, or on one board. The service enforces tasks:read and project membership. */
export async function allTasks(
  ctx: ToolContext,
  boardId?: string,
): Promise<Array<{ boardId: string; task: TaskLike }>> {
  const boards = await ctx.kanban.listBoards(ctx.actor);
  const chosen = boardId ? boards.filter(board => board.id === boardId) : boards;
  const rows: Array<{ boardId: string; task: TaskLike }> = [];
  for (const board of chosen) {
    for (const task of await ctx.kanban.listTasks(ctx.actor, board.id)) {
      rows.push({ boardId: board.id, task });
    }
  }

  return rows;
}

export type TaskLike = Awaited<ReturnType<KanbanService['listTasks']>>[number];

export async function findTask(ctx: ToolContext, taskId: string): Promise<TaskLike> {
  const row = (await allTasks(ctx)).find(entry => entry.task.id === taskId);
  if (!row) {
    throw new AssistantToolError('That task was not found in this camp.');
  }

  return row.task;
}

/** Tasks as the model sees them, each with the name of its column, which is its status. */
export async function taskRows(ctx: ToolContext, boardId?: string) {
  const boards = await ctx.kanban.listBoards(ctx.actor);
  const columns = new Map(boards.flatMap(board => board.columns.map(c => [c.id, c] as const)));
  const projects = new Map(boards.map(board => [board.id, board.name]));

  return (await allTasks(ctx, boardId)).map(entry => ({
    ...taskView(entry.boardId, entry.task),
    column: columns.get(entry.task.columnId)?.name,
    project: projects.get(entry.boardId),
  }));
}

export async function findBoard(ctx: ToolContext, boardId: string) {
  const board = (await ctx.kanban.listBoards(ctx.actor)).find(entry => entry.id === boardId);
  if (!board) {
    throw new AssistantToolError('That project was not found in this camp.');
  }

  return board;
}

/**
 * The task as the assistant may see it. Stricter than the screen: the model never gets task description, subtasks, comments or camper
 * names, and a task that names a camper (mentionsCamper) shows the hidden title for everyone, staff included. Only the title of a task
 * that names no camper is sent as written, because free text that names a child is only caught by the flag-on-save check (step 4B,
 * docs/assistant-privacy.md), which is not built yet. Status, column, priority, dates and ids are sent as stored.
 */
export function taskView(boardId: string, task: TaskLike) {
  // A task that mentions a child is known to the model by its id, status, due day and assignee only.
  if (task.mentionsCamper) {
    return {
      id: task.id,
      boardId,
      columnId: task.columnId,
      title: HIDDEN_TITLE,
      assigneeId: task.assigneeId,
      due: task.due,
      mentionsCamper: true,
      childTextHidden: task.childTextHidden,
    };
  }

  return {
    id: task.id,
    version: task.version,
    boardId,
    columnId: task.columnId,
    title: task.title,
    priority: task.priority,
    assigneeId: task.assigneeId,
    start: task.start,
    due: task.due,
    archived: task.archived,
    mentionsCamper: task.mentionsCamper,
    childTextHidden: task.childTextHidden,
  };
}
