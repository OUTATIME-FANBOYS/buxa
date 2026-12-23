import { describe, expect, it } from 'vitest';
import { offersPanel, pageContextOf } from './pageContext';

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
