'use client';

import type { ReactNode } from 'react';
import type { NotificationItem } from '@buxa/shared';
import { HeaderTools } from '@/components/components/camp';
import { useWorkspaceBellRows } from './Notifications';

/**
 * The work area's top bar, left to right: the shared header tools (Help and the notifications bell, with the task reminders from the
 * boards), then the account. `items` and `unread` are the person's notifications from the server.
 */
export function TaskTopBar({
  account,
  items,
  unread,
}: {
  account: ReactNode;
  items: readonly NotificationItem[];
  unread: number;
}) {
  const { attention } = useWorkspaceBellRows();

  return (
    <>
      <HeaderTools items={items} unread={unread} attention={attention} />
      {account}
    </>
  );
}
