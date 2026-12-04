'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Role as CampRole } from '@buxa/domain';
import { deriveView, emptyBoardState, type BoardState } from '@buxa/shared';
import { createBoardActions, loadAll, type ActionHost, type BoardApi, type BoardActions } from './boardActions';

export type { BoardApi as StoreApi } from './boardActions';
import { useUi } from './UiProvider';

type LoadStatus = 'loading' | 'ready' | 'failed';
interface Ctx {
  s: BoardState;
  actions: BoardActions;
  status: LoadStatus;
  meId: string | null;
  campRole: CampRole | null;
  archived: boolean;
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

  const host = useMemo<ActionHost>(
    () => ({ api, set, get: () => ref.current, notify: (text, opts) => toast(text, opts) }),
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

  const value = useMemo<Ctx>(
    () => ({ s, actions, status, meId, campRole, archived }),
    [s, actions, status, meId, campRole, archived],
  );

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

/** The state (`s`), the actions, the load status, and everything derived from them. Memoised on the pieces that can change it. */
export function useStore() {
  const v = useContext(StoreCtx);
  if (!v) {
    throw new Error('StoreProvider missing');
  }
  const { s, actions, status, meId, campRole, archived } = v;

  return useMemo(() => {
    const view = deriveView(s, campRole, meId);

    return { s, actions, status, ...view, readOnly: archived || view.readOnly };
  }, [s, actions, status, meId, campRole, archived]);
}
