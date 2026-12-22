import { ROUTES } from '@buxa/shared/config/routes';

const ID = '([0-9a-fA-F-]{36})';
const under = (base: string) => new RegExp(`^${base}/${ID}(?:/|$)`);

/** The session or board in an address, and what to call it. Ids only: the server checks them. */
export function pageContextOf(pathname: string): { sessionId?: string; boardId?: string; label: string } | null {
  const sessionId = under(ROUTES.sessions).exec(pathname)?.[1];
  if (sessionId) {
    return { sessionId, label: 'This session' };
  }
  const boardId = under(ROUTES.boards).exec(pathname)?.[1] ?? under(ROUTES.projects).exec(pathname)?.[1];

  return boardId ? { boardId, label: 'This board' } : null;
}
