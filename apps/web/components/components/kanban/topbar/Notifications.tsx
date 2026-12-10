'use client';

import { useMemo } from 'react';
import { useStore } from '@buxa/middleware/providers/providers';
import { useTaskDrawer } from '@buxa/middleware/providers/providers';
import type { BellRow } from '@/components/components/camp/HeaderTools';
import { diffDays, today } from '@buxa/shared';

/**
 * The task reminders for the bell, derived from the boards the server returned: overdue, due today and due tomorrow, for the tasks
 * assigned to the signed-in person. Nothing is stored for them; they are read from the board each time. The camp's own notifications
 * come from the server and are added by the bell itself.
 */
export function useWorkspaceBellRows(): { attention: BellRow[] } {
  const { wsTasks, kindOf, me } = useStore();
  const { openTask } = useTaskDrawer();

  const attention = useMemo<BellRow[]>(
    () =>
      wsTasks
        .flatMap(t => {
          if (t.assigneeId !== me?.id || t.archived || kindOf(t) === 'done' || !t.due) {
            return [];
          }
          const n = diffDays(t.due, today());
          if (n > 1) {
            return [];
          }
          const text =
            n < 0
              ? `“${t.title}” is ${-n} day${n === -1 ? '' : 's'} overdue`
              : n === 0
                ? `“${t.title}” is due today`
                : `“${t.title}” is due tomorrow`;

          return [{ due: t.due, id: t.id, text, icon: 'clock', unread: true, overdue: n < 0 }];
        })
        .sort((a, b) => a.due.localeCompare(b.due))
        .map(row => ({
          key: row.id,
          text: row.text,
          icon: 'clock',
          at: null,
          unread: row.unread,
          onOpen: () => openTask(row.id),
        })),
    [wsTasks, me, kindOf, openTask],
  );

  return { attention };
}
