/* The fake API's members are mocks: reading them to check what was called is the point of these tests. */
/* eslint-disable @typescript-eslint/unbound-method */
import { describe, expect, it, vi } from 'vitest';
import { makeBoard, makeState, makeTask, type BoardState } from '@buxa/shared';
import { CONFLICT_EDIT, CONFLICT_MOVE, createBoardActions, type ActionHost } from '../boardActions';
import { fakeBoardApi } from '../../testing/fakeBoardApi';

/** The actions wired to a plain state variable, so a test can read what the screen would show. */
function harness(initial: BoardState, api = fakeBoardApi({ boards: initial.projects, tasks: initial.tasks })) {
  let state = initial;
  const notify = vi.fn();
  const host: ActionHost = {
    api,
    set: fn => {
      state = fn(state);
    },
    get: () => state,
    notify,
    markSeen: vi.fn(),
  };

  return { actions: createBoardActions(host), api, notify, read: () => state };
}

describe('board actions: what the server answers decides the screen', () => {
  it('a saved task replaces the copy in the state with the one the server returned', async () => {
    const task = makeTask({ id: 't-1', version: 1, title: 'Old' });
    const { actions, api, read, notify } = harness(makeState({ boards: [makeBoard()], tasks: [task] }));
    api.updateTaskAction.mockResolvedValueOnce({ kind: 'ok', value: { ...task, title: 'New', version: 2 } });

    const saved = await actions.updateTask(task, { title: 'New' });

    expect(saved.kind).toBe('saved');
    expect(read().tasks[0]).toMatchObject({ title: 'New', version: 2 });
    expect(api.updateTaskAction).toHaveBeenCalledWith('t-1', { title: 'New', expectedVersion: 1 });
    expect(notify).not.toHaveBeenCalled();
  });

  it('a conflict leaves the state as it was and offers a reload, so the person edit is not overwritten', async () => {
    const task = makeTask({ id: 't-1', version: 1, title: 'Mine' });
    const { actions, api, read, notify } = harness(makeState({ boards: [makeBoard()], tasks: [task] }));
    const serverCopy = makeTask({ id: 't-1', version: 4, title: 'Theirs' });
    api.updateTaskAction.mockResolvedValueOnce({ kind: 'conflict', currentVersion: 4, task: serverCopy });

    const saved = await actions.updateTask(task, { title: 'Mine' });

    expect(saved.kind).toBe('conflict');
    expect(read().tasks[0]).toEqual(task);
    const [text, opts] = notify.mock.calls[0] as [string, { tone?: string; action?: { label: string } }];
    expect(text).toBe(CONFLICT_EDIT);
    expect(opts).toMatchObject({ tone: 'error', action: { label: 'Reload' } });
  });

  it('a refused write says why, and changes nothing', async () => {
    const task = makeTask({ id: 't-1', version: 1, title: 'Keep' });
    const { actions, api, read, notify } = harness(makeState({ boards: [makeBoard()], tasks: [task] }));
    api.updateTaskAction.mockResolvedValueOnce({ kind: 'refused', message: 'That date is not allowed.' });

    const saved = await actions.updateTask(task, { due: '2000-01-01' });

    expect(saved).toEqual({ kind: 'refused', message: 'That date is not allowed.' });
    expect(read().tasks[0]).toEqual(task);
    expect(notify).toHaveBeenCalledWith('That date is not allowed.', { tone: 'error' });
  });

  it('a board the server no longer returns leaves the screen, and nothing else changes', async () => {
    const board = makeBoard({ id: 'b-gone' });
    const { actions, api, read } = harness(makeState({ boards: [board] }));
    api.loadBoard.mockResolvedValueOnce({ ok: false, reason: 'not-found' });

    const shown = await actions.openBoard('b-gone');

    expect(shown).toBe(false);
    expect(read().projects).toEqual([]);
  });

  it('a stale move reloads the board, so the screen shows the server order', async () => {
    const board = makeBoard();
    const task = makeTask({ id: 't-1', version: 1 });
    const { actions, api, notify } = harness(makeState({ boards: [board], tasks: [task] }));
    api.moveTaskAction.mockResolvedValueOnce({
      kind: 'conflict',
      currentVersion: 2,
      task: makeTask({ id: 't-1', version: 2, columnId: 'c-done' }),
    });

    const saved = await actions.moveTask(task, 'c-done', null);

    expect(saved.kind).toBe('conflict');
    expect(api.loadBoard).toHaveBeenCalledWith(board.id);
    expect(notify).toHaveBeenCalledWith(CONFLICT_MOVE, expect.anything());
  });
});
