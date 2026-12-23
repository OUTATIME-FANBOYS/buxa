import { isUuid, type Actor } from '@buxa/domain';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';

/** What the person is looking at, as ids only. It comes from the browser, so each id is checked before it is used. */
export interface PageContext {
  sessionId?: string;
  boardId?: string;
}

/**
 * The part of the context this person may read, as a line for the model. Each id is looked up through the same service the screens
 * use; one the person cannot see is left out, with no sign that it exists.
 */
export async function describePage(
  actor: Actor,
  page: PageContext | undefined,
  deps: { classes: ClassService; kanban: KanbanService },
): Promise<string | undefined> {
  const lines: string[] = [];
  const { sessionId, boardId } = page ?? {};
  if (sessionId && isUuid(sessionId)) {
    const sessions = await deps.classes.listSessions(actor).catch(() => null);
    if (sessions?.ok && sessions.value.some(session => session.id === sessionId)) {
      lines.push(`The person is looking at the session with id ${sessionId}.`);
    }
  }
  if (boardId && isUuid(boardId)) {
    const boards = await deps.kanban.listBoards(actor).catch(() => []);
    if (boards.some(board => board.id === boardId)) {
      lines.push(`The person is looking at the board with id ${boardId}.`);
    }
  }

  return lines.length > 0 ? lines.join(' ') : undefined;
}
