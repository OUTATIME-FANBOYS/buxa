import { describe, expect, it } from 'vitest';
import { pageContextOf } from './pageContext';

const ID = '3f2b8c1a-9d4e-4f6a-8b2c-1a2b3c4d5e6f';

describe('pageContextOf', () => {
  it('takes the id of the session or board being viewed, and nothing else', () => {
    expect(pageContextOf(`/camp/sessions/${ID}/groups`)).toEqual({ sessionId: ID, label: 'This session' });
    expect(pageContextOf(`/camp/boards/${ID}`)).toEqual({ boardId: ID, label: 'This board' });
    expect(pageContextOf('/camp/sessions/new')).toBeNull();
    expect(pageContextOf(`/camp/people/${ID}`)).toBeNull();
  });
});
