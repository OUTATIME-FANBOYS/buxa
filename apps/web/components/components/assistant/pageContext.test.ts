import { ROUTES } from '@buxa/shared/config/routes';
import { describe, expect, it } from 'vitest';
import { offersPanel, pageContextOf, startPageOf } from './pageContext';

const ID = '3f2b8c1a-9d4e-4f6a-8b2c-1a2b3c4d5e6f';

describe('pageContextOf', () => {
  it('takes the id of the session or board being viewed, and nothing else', () => {
    expect(pageContextOf(`/camp/sessions/${ID}/groups`)).toEqual({ sessionId: ID, label: 'This session' });
    expect(pageContextOf(`/camp/boards/${ID}`)).toEqual({ boardId: ID, label: 'This board' });
    expect(pageContextOf('/camp/sessions/new')).toBeNull();
    expect(pageContextOf(`/camp/people/${ID}`)).toBeNull();
  });
});

it('offers the panel from the top bar on sessions and board pages only', () => {
  for (const path of ['/camp/sessions', '/camp/sessions/new', '/camp/boards', '/camp/boards/abc', '/camp/projects']) {
    expect(offersPanel(path), path).toBe(true);
  }
  for (const path of ['/assistant', '/camp', '/camp/people', '/camp/tasks', '/camp/sessions-report']) {
    expect(offersPanel(path), path).toBe(false);
  }
});

describe('startPageOf', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it('names the page the panel is beside, and nothing on the full assistant page', () => {
    expect(startPageOf(ROUTES.projects)).toEqual({ area: 'projects' });
    expect(startPageOf(`${ROUTES.projects}/${id}`)).toEqual({ area: 'board', boardId: id });
    expect(startPageOf(ROUTES.sessions)).toEqual({ area: 'sessions' });
    expect(startPageOf(`${ROUTES.sessions}/${id}`)).toEqual({ area: 'session' });
    expect(startPageOf('/camp/assistant')).toBeNull();
  });
});
