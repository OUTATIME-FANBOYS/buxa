'use client';

/** One place for what "move / archive / delete" mean to the person, including the toast and the undo. Each saves on the server. */
import { useMemo } from 'react';
import type { Column, Task } from '@buxa/shared';
import { useStore } from '../providers/store';
import { useTaskDrawer } from '../providers/TaskDrawerContext';
import { useUi } from '../providers/UiProvider';

export function useTaskCommands() {
  const { actions } = useStore();
  const { toast } = useUi();
  const { openTask } = useTaskDrawer();

  return useMemo(
    () => ({
      open: (t: Task) => openTask(t.id),
      async moveTo(t: Task, c: Column) {
        const saved = await actions.moveTask(t, c.id, null);
        if (saved.kind === 'saved') {
          toast(`Moved to ${c.name}`);
        }
      },
      async duplicate(t: Task) {
        const saved = await actions.duplicateTask(t);
        if (saved.kind === 'saved') {
          const id = saved.value.id;
          toast('Task duplicated', { action: { label: 'Open', run: () => openTask(id) } });
        }

        return saved;
      },
      async toggleArchive(t: Task) {
        const saved = await actions.archiveTask(t, !t.archived);
        if (saved.kind === 'saved') {
          toast(t.archived ? 'Task restored' : 'Task archived');
        }
      },
      async remove(t: Task) {
        const saved = await actions.deleteTask(t);
        if (saved.kind === 'saved') {
          toast('Task deleted', {
            action: {
              label: 'Undo',
              run: () => {
                void actions.restoreTask(t);
              },
            },
          });
        }
      },
    }),
    [actions, toast, openTask],
  );
}
export type TaskCommands = ReturnType<typeof useTaskCommands>;
