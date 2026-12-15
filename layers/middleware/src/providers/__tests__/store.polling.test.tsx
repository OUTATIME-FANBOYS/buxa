// @vitest-environment jsdom
/* The fake API's members are mocks: reading them to check what was called is the point of these tests. */
/* eslint-disable @typescript-eslint/unbound-method */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { makeBoard, makeTask } from '@buxa/shared';
import { requirePresent } from '@buxa/domain';
import { fakeBoardApi } from '../../testing/fakeBoardApi';
import { BOARD_MAX_BACKOFF_MS, BOARD_POLL_MS, StoreProvider, boardPollDelay, useStore } from '../store';
import { UiProvider } from '../UiProvider';

const NoDialog = () => null;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Api = ReturnType<typeof useStore>;
let view: Api | undefined;

function Probe() {
  view = useStore();

  return null;
}

/** Lets the timers run for `ms`, and any promise the store starts, inside React's act. */
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('StoreProvider polls the open board for changes', () => {
  let root: Root;
  let mounted = true;

  beforeEach(() => {
    vi.useFakeTimers();
    view = undefined;
    mounted = true;
    setVisibility('visible');
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    if (mounted) {
      act(() => root.unmount());
    }
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  function mount(api: ReturnType<typeof fakeBoardApi>) {
    act(() => {
      root.render(
        <UiProvider Dialog={NoDialog}>
          <StoreProvider api={api} meId="p-ava" campRole="staff">
            <Probe />
          </StoreProvider>
        </UiProvider>,
      );
    });
  }

  /** Mounts the store with one board loaded at revision 0, and lets the initial load finish. */
  async function mountReady() {
    const api = fakeBoardApi({
      boards: [makeBoard({ id: 'b-1' })],
      tasks: [makeTask({ id: 't-1', boardId: 'b-1' })],
    });
    mount(api);
    await advance(0);
    expect(requirePresent(view, 'view').status).toBe('ready');

    return api;
  }

  it('the poll interval is 20 seconds', () => {
    expect(BOARD_POLL_MS).toBe(20_000);
  });

  it('doubles the wait after each failed read, up to five minutes, and resets on a good read', () => {
    expect(boardPollDelay(0)).toBe(BOARD_POLL_MS);
    expect(boardPollDelay(1)).toBe(40_000);
    expect(boardPollDelay(2)).toBe(80_000);
    expect(boardPollDelay(10)).toBe(BOARD_MAX_BACKOFF_MS);
  });

  it('waits longer after each failed read, and checks again on schedule once the reads work', async () => {
    const api = await mountReady();
    const base = api.loadBoardChanges.mock.calls.length;
    api.loadBoardChanges.mockRejectedValue(new Error('network down'));

    await advance(BOARD_POLL_MS); // t=20s: first failure, next check after 40s
    expect(api.loadBoardChanges.mock.calls.length).toBe(base + 1);
    await advance(BOARD_POLL_MS * 2 - 1); // t=59s: still waiting
    expect(api.loadBoardChanges.mock.calls.length).toBe(base + 1);
    await advance(1); // t=60s: second failure, next check after 80s
    expect(api.loadBoardChanges.mock.calls.length).toBe(base + 2);
    await advance(80_000 - 1);
    expect(api.loadBoardChanges.mock.calls.length).toBe(base + 2);
    await advance(1); // t=140s
    expect(api.loadBoardChanges.mock.calls.length).toBe(base + 3);

    api.loadBoardChanges.mockResolvedValue({ ok: true, value: { changedAt: null, revision: 0 } });
    await advance(BOARD_MAX_BACKOFF_MS); // a good read is in here, and the short wait returns
    const afterRecovery = api.loadBoardChanges.mock.calls.length;
    await advance(BOARD_POLL_MS * 2);
    expect(api.loadBoardChanges.mock.calls.length).toBe(afterRecovery + 2);
  });

  it('returning to the window checks the board straight away', async () => {
    const api = await mountReady();
    const markerReads = api.loadBoardChanges.mock.calls.length;

    window.dispatchEvent(new Event('focus'));
    await advance(0);

    expect(api.loadBoardChanges.mock.calls.length).toBe(markerReads + 1);
  });

  it('a changed revision reloads the board exactly once', async () => {
    const api = await mountReady();
    expect(api.loadBoard).toHaveBeenCalledTimes(1);

    api.loadBoardChanges.mockResolvedValue({ ok: true, value: { changedAt: '2026-12-06T10:00:00Z', revision: 1 } });
    await advance(BOARD_POLL_MS);
    expect(api.loadBoard).toHaveBeenCalledTimes(2);

    // The reload recorded revision 1, so further polls at the same revision do not reload again.
    await advance(BOARD_POLL_MS * 3);
    expect(api.loadBoard).toHaveBeenCalledTimes(2);
  });

  it('an unchanged revision triggers no reload, only the marker read', async () => {
    const api = await mountReady();
    const markerReads = api.loadBoardChanges.mock.calls.length;

    await advance(BOARD_POLL_MS * 3);

    expect(api.loadBoardChanges.mock.calls.length).toBe(markerReads + 3);
    expect(api.loadBoard).toHaveBeenCalledTimes(1);
  });

  it('a hidden document does not poll, and a visible one checks once straight away', async () => {
    const api = await mountReady();
    const markerReads = api.loadBoardChanges.mock.calls.length;

    setVisibility('hidden');
    await advance(BOARD_POLL_MS * 3);
    expect(api.loadBoardChanges.mock.calls.length).toBe(markerReads);

    setVisibility('visible');
    await advance(0);
    expect(api.loadBoardChanges.mock.calls.length).toBe(markerReads + 1);
  });

  it('unmounting stops the timer', async () => {
    const api = await mountReady();
    const markerReads = api.loadBoardChanges.mock.calls.length;

    act(() => root.unmount());
    mounted = false;
    await advance(BOARD_POLL_MS * 3);

    expect(api.loadBoardChanges.mock.calls.length).toBe(markerReads);
  });

  it('a held board (a drag or an open edit) is not reloaded until the hold is released', async () => {
    const api = await mountReady();
    const release = requirePresent(view, 'view').holdRefresh();
    api.loadBoardChanges.mockResolvedValue({ ok: true, value: { changedAt: null, revision: 4 } });

    await advance(BOARD_POLL_MS);
    expect(api.loadBoard).toHaveBeenCalledTimes(1);

    release();
    await advance(BOARD_POLL_MS);
    expect(api.loadBoard).toHaveBeenCalledTimes(2);
  });

  it('a failed poll is ignored: the board stays and the next tick tries again', async () => {
    const api = await mountReady();
    api.loadBoardChanges.mockRejectedValueOnce(new Error('network down'));
    api.loadBoardChanges.mockResolvedValueOnce({ ok: false, reason: 'forbidden' });

    // t=20s the read rejects; the next read waits 40s, to t=60s, where the server answers "forbidden".
    await advance(BOARD_POLL_MS * 2);
    expect(requirePresent(view, 'view').projects.map(p => p.id)).toEqual(['b-1']);
    expect(api.loadBoardChanges).toHaveBeenCalledTimes(2);
    expect(api.loadBoard).toHaveBeenCalledTimes(1);
    await advance(BOARD_POLL_MS);
    expect(api.loadBoard).toHaveBeenCalledTimes(1);

    // The next read waits 80s, to t=140s, and finds a new revision.
    api.loadBoardChanges.mockResolvedValue({ ok: true, value: { changedAt: null, revision: 2 } });
    await advance(BOARD_POLL_MS * 4 - 1);
    expect(api.loadBoard).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.loadBoard).toHaveBeenCalledTimes(2);
  });
});
