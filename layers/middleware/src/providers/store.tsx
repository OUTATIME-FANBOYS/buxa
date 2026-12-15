'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Role as CampRole } from '@buxa/domain';
import { deriveView, emptyBoardState, type BoardState } from '@buxa/shared';
import {
  createBoardActions,
  loadAll,
  openBoard,
  type ActionHost,
  type BoardApi,
  type BoardActions,
} from './boardActions';

export type { BoardApi as StoreApi } from './boardActions';
import { useUi } from './UiProvider';

type LoadStatus = 'loading' | 'ready' | 'failed';

/** How often the open board's change marker is checked, in milliseconds. */
export const BOARD_POLL_MS = 20_000;
/** The longest wait between checks after failed reads. A failure doubles the wait from BOARD_POLL_MS, up to this. */
export const BOARD_MAX_BACKOFF_MS = 5 * 60_000;

/** The wait before the next check after `failures` failed reads in a row (none when there were none). */
export function boardPollDelay(failures: number): number {
  return failures === 0 ? BOARD_POLL_MS : Math.min(BOARD_POLL_MS * 2 ** failures, BOARD_MAX_BACKOFF_MS);
}

interface Ctx {
  s: BoardState;
  actions: BoardActions;
  status: LoadStatus;
  meId: string | null;
  campRole: CampRole | null;
  archived: boolean;
  holdRefresh: () => () => void;
}
const StoreCtx = createContext<Ctx | null>(null);

/**
 * The staff board's state. Everything in it came from the server: the boards the signed-in person can see, their columns, tasks,
 * members and activity, and the camp's people. The only things kept in the browser are the UI choices (the open board and view).
 * `api` is the server actions, passed in by the web app. `campRole` is the person's role in the camp being worked in (null when
 * there is no camp). `archived` makes the camp read-only for everyone, whatever the role.
 */
export function StoreProvider({
  api,
  meId,
  campRole = null,
  archived = false,
  children,
}: {
  api: BoardApi;
  meId: string | null;
  campRole?: CampRole | null;
  archived?: boolean;
  children: ReactNode;
}) {
  const { toast } = useUi();
  const [s, setS] = useState<BoardState>(() => emptyBoardState());
  const [status, setStatus] = useState<LoadStatus>('loading');
  // The latest state, updated with every change, so an action sees what an earlier one just did.
  const ref = useRef(s);

  const set = useCallback((fn: (state: BoardState) => BoardState) => {
    setS(prev => {
      const next = fn(prev);
      ref.current = next;

      return next;
    });
  }, []);

  // The revision of each board the store last loaded, from its change marker.
  const seen = useRef(new Map<string, number>());
  // How many screens are holding the board still (a drag in progress, an open edit form). A poll does not reload while any is.
  const holds = useRef(0);
  const holdRefresh = useCallback(() => {
    holds.current += 1;
    let released = false;

    return () => {
      if (!released) {
        released = true;
        holds.current -= 1;
      }
    };
  }, []);

  const host = useMemo<ActionHost>(
    () => ({
      api,
      set,
      get: () => ref.current,
      notify: (text, opts) => toast(text, opts),
      markSeen: (boardId, revision) => seen.current.set(boardId, revision),
    }),
    [api, set, toast],
  );
  const actions = useMemo(() => createBoardActions(host), [host]);

  useEffect(() => {
    let live = true;
    void loadAll(host).then(result => {
      if (live) {
        setStatus(result);
      }
    });

    return () => {
      live = false;
    };
  }, [host]);

  const boardId = s.ui.boardId;
  useEffect(() => {
    if (status !== 'ready' || !boardId) {
      return;
    }
    let live = true;
    let inFlight = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const visible = () => document.visibilityState === 'visible';
    // One timer at a time: every check, whatever started it, replaces the pending one.
    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = live ? setTimeout(() => void check(), ms) : undefined;
    };
    // One check: read the marker, and reload the board only when its revision is one the store has not seen. A failed read is not
    // shown; the next check waits longer (boardPollDelay), and a good read starts the short wait again.
    const check = async () => {
      if (!live || inFlight) {
        return;
      }
      if (!visible() || holds.current > 0) {
        schedule(BOARD_POLL_MS);

        return;
      }
      inFlight = true;
      let ok = false;
      try {
        const marker = await host.api.loadBoardChanges(boardId);
        if (live && marker.ok) {
          ok = true;
          const last = seen.current.get(boardId);
          if (last === undefined) {
            seen.current.set(boardId, marker.value.revision);
          } else if (marker.value.revision !== last && holds.current === 0) {
            await openBoard(host, boardId);
          }
        }
      } catch {
        // A transient failure is not shown; the next check tries again, after a longer wait.
      } finally {
        inFlight = false;
      }
      failures = ok ? 0 : failures + 1;
      schedule(boardPollDelay(failures));
    };
    // The first check is the one after the timer; a return to the window or the tab checks straight away.
    schedule(BOARD_POLL_MS);
    const onReturn = () => {
      if (visible()) {
        void check();
      }
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);

    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [host, boardId, status]);

  const value = useMemo<Ctx>(
    () => ({ s, actions, status, meId, campRole, archived, holdRefresh }),
    [s, actions, status, meId, campRole, archived, holdRefresh],
  );

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

/** The state (`s`), the actions, the load status, and everything derived from them. Memoised on the pieces that can change it. */
export function useStore() {
  const v = useContext(StoreCtx);
  if (!v) {
    throw new Error('StoreProvider missing');
  }
  const { s, actions, status, meId, campRole, archived, holdRefresh } = v;

  return useMemo(() => {
    const view = deriveView(s, campRole, meId);

    // An archived camp is read-only for everyone, so each write check below starts from `archived`.
    const canEditProject = (boardId: string | null | undefined) => !archived && view.canEditProject(boardId);

    return {
      s,
      actions,
      status,
      holdRefresh,
      ...view,
      archived,
      readOnly: archived || view.readOnly,
      canEditProject,
      canManageBoards: !archived && view.canManageBoards,
    };
  }, [s, actions, status, meId, campRole, archived, holdRefresh]);
}
