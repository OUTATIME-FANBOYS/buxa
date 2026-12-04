'use client';

import type { ReactNode } from 'react';
import { useStore } from './store';

/**
 * The work pages wait for the first load: the boards the person can see and the camp's people. Until it is done, nothing renders, and
 * a failed load says so with a retry. The server layout has already sent anyone without a session to sign-in.
 */
export function WorkGate({ children }: { children: ReactNode }) {
  const { status } = useStore();
  if (status === 'loading') {
    return (
      <p className="muted" role="status" style={{ padding: 24 }}>
        Loading…
      </p>
    );
  }
  if (status === 'failed') {
    return (
      <p className="muted" role="alert" style={{ padding: 24 }}>
        The board could not be loaded. Reload the page to try again.
      </p>
    );
  }

  return <>{children}</>;
}
