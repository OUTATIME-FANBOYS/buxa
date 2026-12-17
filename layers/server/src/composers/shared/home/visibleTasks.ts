import { authorize, hidesChildText, type Actor } from '@buxa/domain';
import type { Board, Task } from '@buxa/contracts';
import type { HomeTask, TaskSummary } from '@buxa/shared/home/homeData';
import { addCampDays } from './campSchedule';

/** Days ahead that count as "due soon" on a home screen. */
export const DUE_SOON_DAYS = 7;

/**
 * The one task filter for home screens. Returns the open tasks a viewer may see, redacted, in the same form the board shows them.
 *
 * - Board membership: only tasks on `boards`. Pass the boards from services.kanban.listBoards (the Boards page's own list, which
 *   applies membership). A task on any other board is dropped, even if it is passed in.
 * - Access: no tasks:read means no tasks at all (the caller also removes the card).
 * - Child text: a task that names a child is restricted for a viewer without people:read_child_details (canSeeChildDetails). Its title
 *   is null, `restricted` is true, and status, due date and assignee are kept. The title never reaches the result.
 *
 * Archived and completed tasks are not returned: a home screen lists open work only.
 */
export function visibleTasksFor(
  actor: Actor,
  boards: readonly Board[],
  tasks: readonly Task[],
  today: string,
): HomeTask[] {
  if (!authorize(actor, 'tasks:read').allow) {
    return [];
  }
  const boardNames = new Map(boards.map(board => [board.id, board.name]));
  const soon = addCampDays(today, DUE_SOON_DAYS);

  return tasks
    .filter(task => boardNames.has(task.boardId) && !task.archived && task.completedAt === null)
    .map(task => {
      const restricted =
        task.childTextHidden || hidesChildText(actor, { mentionedPersonIds: task.childMentions.map(m => m.personId) });
      const due = task.due;

      return {
        id: task.id,
        boardId: task.boardId,
        boardName: boardNames.get(task.boardId) ?? '',
        title: restricted ? null : task.title,
        restricted,
        due,
        assigneeId: task.assigneeId,
        overdue: due !== null && due < today,
        dueSoon: due !== null && due >= today && due <= soon,
      };
    });
}

/** The order of rows on a home card: overdue, then due soon, then unassigned, then the rest. Earlier due days first within a group. */
function rank(task: HomeTask): number {
  if (task.overdue) return 0;
  if (task.dueSoon) return 1;
  if (task.assigneeId === null) return 2;

  return 3;
}

/**
 * The tasks card, from the visible set only, so every count equals the list its link opens. `open` is all visible open tasks,
 * `overdue` and `dueSoon` are subsets, and `rows` is the first `limit` in card order.
 */
export function summarizeTasks(visible: readonly HomeTask[], limit: number): TaskSummary {
  const ordered = [...visible].sort(
    (a, b) => rank(a) - rank(b) || (a.due ?? '\uffff').localeCompare(b.due ?? '\uffff') || a.id.localeCompare(b.id),
  );

  return {
    open: visible.length,
    overdue: visible.filter(task => task.overdue).length,
    dueSoon: visible.filter(task => task.dueSoon).length,
    rows: ordered.slice(0, limit),
  };
}
