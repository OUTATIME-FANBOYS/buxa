'use client';

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Column, Project, Task } from '@buxa/shared';
import { useStore } from '../providers/store';
import { boardDndReducer, idleDnd } from '@buxa/shared';
import { createDrag } from '@buxa/shared';
import { useUi } from '../providers/UiProvider';

/**
 * Drag and drop for a board. Cards use pointer tracking (lib/cardDrag); columns keep native drag on desktop,
 * and every column also has Move left/right in its menu. The drag state is one reducer (state/boardDnd).
 */
export function useBoardDnd(project: Project, tasks: Task[], manual: boolean) {
  const { actions, holdRefresh } = useStore();
  const { toast } = useUi();
  const [dnd, dispatch] = useReducer(boardDndReducer, idleDnd);
  const scroller = useRef<HTMLDivElement>(null);
  // A drag holds the board still: a background reload would move the cards out from under the pointer.
  const dragging = dnd.mode !== 'idle';
  useEffect(() => (dragging ? holdRefresh() : undefined), [dragging, holdRefresh]);

  // The drag reads the latest values when the pointer moves. A layout effect refreshes them before the browser paints,
  // and never during render, so an abandoned render cannot leave a stale value behind.
  // A drop saves the move on the server: the task (as the screen read it) and its target column. The drag only knows the id.
  const moveById = (id: string, columnId: string, beforeId: string | null) => {
    const task = tasks.find(t => t.id === id);
    if (task) {
      void actions.moveTask(task, columnId, beforeId);
    }
  };
  const latest = useRef({ moveTask: moveById, tasks, manual, columns: project.columns, toast });
  useLayoutEffect(() => {
    latest.current = { moveTask: moveById, tasks, manual, columns: project.columns, toast };
  });
  const [dragger] = useState(() =>
    createDrag({
      batch: flushSync,
      root: () => scroller.current,
      setDrag: d => dispatch(d?.kind === 'task' ? { type: 'taskGrabbed', id: d.id } : { type: 'cleared' }),
      setOver: over => dispatch({ type: 'taskOver', over }),
      latest: () => latest.current,
    }),
  );
  const grab = useCallback((e: React.PointerEvent<HTMLElement>, id: string) => dragger.grab(e, id), [dragger]);
  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (dragger.active()) {
        e.preventDefault();
      }
    };
    addEventListener('touchmove', block, { passive: false });

    return () => {
      removeEventListener('touchmove', block);
      dragger.destroy();
    };
  }, [dragger]);

  const columnDrag = {
    start(e: React.DragEvent<HTMLElement>, col: Column) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', col.id);
      dispatch({ type: 'columnGrabbed', id: col.id });
    },
    end: () => dispatch({ type: 'cleared' }),
    over(e: React.DragEvent<HTMLElement>, col: Column) {
      if (dnd.mode !== 'column' || dnd.id === col.id) {
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const r = e.currentTarget.getBoundingClientRect();
      dispatch({ type: 'columnOver', over: { id: col.id, side: e.clientX < r.left + r.width / 2 ? 'l' : 'r' } });
    },
    drop(e: React.DragEvent<HTMLElement>, col: Column) {
      if (dnd.mode !== 'column' || !dnd.over) {
        return;
      }
      e.preventDefault();
      const i = project.columns.findIndex(c => c.id === col.id);
      const column = project.columns.find(c => c.id === dnd.id);
      const before = dnd.over.side === 'l' ? col.id : (project.columns[i + 1]?.id ?? null);
      if (column) {
        void actions.moveColumn(project.id, column, before);
      }
      dispatch({ type: 'cleared' });
    },
    leave(e: React.DragEvent<HTMLElement>, col: Column) {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        dispatch({ type: 'columnLeft', id: col.id });
      }
    },
  };

  return { dnd, scroller, grab, columnDrag };
}
