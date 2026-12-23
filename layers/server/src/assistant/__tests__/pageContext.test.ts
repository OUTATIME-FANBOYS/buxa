import { describe, expect, it } from 'vitest';
import { ask, turnOn, world } from './fixtures';

describe('page context', () => {
  it('reaches the model only for ids the person can read', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');
    const outsider = w.actorFor('staff', 'person');
    const board = await w.kanban.createBoard(admin, { name: 'Trips', description: '' });
    const unknown = '3f2b8c1a-9d4e-4f6a-8b2c-1a2b3c4d5e6f';
    const page = { boardId: board.id, sessionId: unknown };

    await w.assistant.chats.send(admin, null, ask('sessions.list', {}, 'What is this?'), '24h', page);
    expect(w.model.requests[0]?.page).toBe(`The person is looking at the board with id ${board.id}.`);

    w.model.requests.length = 0;
    await w.assistant.chats.send(outsider, null, ask('sessions.list', {}, 'What is this?'), '24h', page);
    expect(w.model.requests.length).toBeGreaterThan(0);
    expect(w.model.requests.every(request => request.page === undefined)).toBe(true);
  });
});
