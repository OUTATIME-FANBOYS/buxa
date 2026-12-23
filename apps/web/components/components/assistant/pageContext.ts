import type { StartPage } from '@buxa/server/assistant';
import { ROUTES } from '@buxa/shared/config/routes';

const ID = '([0-9a-fA-F-]{36})';
const under = (base: string) => new RegExp(`^${base}/${ID}(?:/|$)`);

/**
 * Whether the top bar offers Ask Buxa: on the sessions and board pages, where it opens beside the work. Everywhere else the
 * sidebar row is the one way in.
 */
export function offersPanel(pathname: string): boolean {
  return [ROUTES.sessions, ROUTES.boards, ROUTES.projects].some(
    base => pathname === base || pathname.startsWith(`${base}/`),
  );
}

/** The session or board in an address, and what to call it. Ids only: the server checks them. */
export function pageContextOf(pathname: string): { sessionId?: string; boardId?: string; label: string } | null {
  const sessionId = under(ROUTES.sessions).exec(pathname)?.[1];
  if (sessionId) {
    return { sessionId, label: 'This session' };
  }
  const boardId = under(ROUTES.boards).exec(pathname)?.[1] ?? under(ROUTES.projects).exec(pathname)?.[1];

  return boardId ? { boardId, label: 'This board' } : null;
}

/** Which kind of page the panel is beside, so it can open on that subject. Null where there is no panel. */
export function startPageOf(pathname: string): StartPage | null {
  if (!offersPanel(pathname)) {
    return null;
  }
  const context = pageContextOf(pathname);
  if (context?.boardId) {
    return { area: 'board', boardId: context.boardId };
  }
  if (context?.sessionId) {
    return { area: 'session' };
  }

  return { area: pathname.startsWith(ROUTES.sessions) ? 'sessions' : 'projects' };
}
