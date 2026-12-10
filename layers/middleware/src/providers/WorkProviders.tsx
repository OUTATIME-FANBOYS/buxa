'use client';

import type { ReactNode } from 'react';
import type { Role } from '@buxa/domain';
import type { SessionIdentity } from '@buxa/shared';
import { WorkGate } from './WorkGate';
import { StoreProvider, type StoreApi } from './store';
import { TaskDrawerProvider } from './TaskDrawerContext';

/**
 * The staff board's state and task drawer for every work page, acting as the signed-in person. The data is read from and written to
 * the server through `api` (the web app's server actions). `drawer` is the task drawer; the screens layer passes it in so providers do
 * not depend on components.
 */
export function WorkProviders({
  api,
  user,
  campRole = null,
  archived = false,
  children,
  drawer,
}: {
  api: StoreApi;
  user: SessionIdentity;
  campRole?: Role | null;
  archived?: boolean;
  children: ReactNode;
  drawer?: ReactNode;
}) {
  return (
    <StoreProvider api={api} meId={user.id} campRole={campRole} archived={archived}>
      <TaskDrawerProvider>
        <WorkGate>
          {children}
          {drawer}
        </WorkGate>
      </TaskDrawerProvider>
    </StoreProvider>
  );
}
