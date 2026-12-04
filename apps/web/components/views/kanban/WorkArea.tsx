'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import type { Role } from '@buxa/domain';
import { TaskDrawer } from '@/components/components/kanban/drawer';
import type { SessionIdentity } from '@buxa/shared';
import * as boardApi from '@/actions/kanban';

// The staff board's state is read from the server through the server actions in apps/web/actions/kanban.ts, and the state is held in
// the browser only while the page is open. The whole work area is client-only. The task drawer is composed here, in the screens layer,
// so the providers do not depend on components.
export const WorkArea = dynamic(
  () =>
    import('@buxa/middleware/providers/providers').then(m => ({
      default: ({
        user,
        campRole,
        archived,
        children,
      }: {
        user: SessionIdentity;
        campRole?: Role | null;
        archived?: boolean;
        children: ReactNode;
      }) => (
        <m.WorkProviders api={boardApi} user={user} campRole={campRole} archived={archived} drawer={<TaskDrawer />}>
          {children}
        </m.WorkProviders>
      ),
    })),
  {
    ssr: false,
    loading: () => (
      <p className="muted" role="status" style={{ padding: 24 }}>
        Loading…
      </p>
    ),
  },
);
