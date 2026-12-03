/**
 * Card drag: 1:1 pointer tracking with a lifted ghost, auto-scroll, velocity-carrying spring settle, interruptible.
 * Interface: createDrag(deps) → { grab(event, id), active(), destroy() }. All DOM work is hidden behind it.
 */
import type { Column, Task } from './types';
import { haptic, reduceMotion, springAnimate, VelocityTracker } from '../motion';
import { requirePresent } from '@buxa/domain';

/* ---------- Pointer-driven card drag: 1:1 tracking, velocity handoff, interruptible ---------- */
export type Drag = { kind: 'task' | 'column'; id: string } | null;
export type Over = { columnId: string; beforeId: string | null };

let lastDragEnd = 0;
export const justDragged = () => Date.now() - lastDragEnd < 250;

interface DragDeps {
  root: () => HTMLElement | null;
  setDrag: (d: Drag) => void;
  setOver: (o: Over | null) => void;
  /** Runs the drop's state changes as one synchronous batch (the React layer passes flushSync). */
  batch: (fn: () => void) => void;
  latest: () => {
    moveTask: (id: string, col: string, before: string | null) => void;
    tasks: Task[];
    manual: boolean;
    columns: Column[];
    toast: (t: string) => void;
  };
}
/**
 * A grab moves through explicit phases, so no optional field has to be read to know where it is:
 * pressed (pointer down, not moved far enough yet) → dragging (ghost lifted, following the pointer).
 */
type Phase = { kind: 'pressed'; timer?: number } | { kind: 'dragging'; ghost: HTMLElement; raf?: number };

interface DragSession {
  id: string;
  el: HTMLElement;
  type: string;
  pid: number;
  sx: number;
  sy: number;
  x: number;
  y: number;
  offX: number;
  offY: number;
  w: number;
  h: number;
  vel: VelocityTracker;
  over: Over | null;
  colEl?: HTMLElement;
  phase: Phase;
}

const ghostOf = (session: DragSession): HTMLElement | undefined =>
  session.phase.kind === 'dragging' ? session.phase.ghost : undefined;

export function createDrag(d: DragDeps) {
  // The one grab in progress, if any. A drop's settle animation runs alongside a new grab, so it is tracked apart.
  let session: DragSession | null = null;
  let settling: (() => void) | null = null;

  const findOver = (): Over | null => {
    const root = d.root();
    const cur = session;
    if (!root || !cur) {
      return null;
    }
    const cols = Array.from(root.querySelectorAll<HTMLElement>('.column'));
    if (!cols.length) {
      return null;
    }
    const dist = (c: HTMLElement) => {
      const r = c.getBoundingClientRect();

      return cur.x < r.left ? r.left - cur.x : cur.x > r.right ? cur.x - r.right : 0;
    };
    const col = cols.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    cur.colEl = col;
    let before: string | null = null;
    if (d.latest().manual) {
      for (const el of Array.from(col.querySelectorAll<HTMLElement>('[data-card-id]'))) {
        if (el.dataset.cardId === cur.id) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (cur.y < r.top + r.height / 2) {
          before = requirePresent(el.dataset.cardId, 'el.dataset.cardId');
          break;
        }
      }
    }

    return { columnId: requirePresent(col.dataset.colId, 'col.dataset.colId'), beforeId: before };
  };
  const refresh = () => {
    const o = findOver();
    if (!o || !session) {
      return;
    }
    if (session.over?.columnId !== o.columnId || session.over.beforeId !== o.beforeId) {
      session.over = o;
      d.setOver(o);
    }
  };
  const loop = () => {
    const cur = session;
    if (!cur || cur.phase.kind !== 'dragging') {
      return;
    }
    const root = d.root();
    if (!root) {
      return;
    }
    const phase = cur.phase;
    let dx = 0;
    let dy = 0;
    const r = root.getBoundingClientRect();
    if (cur.x < r.left + 56) {
      dx = -Math.min(14, Math.ceil((56 - (cur.x - r.left)) / 4));
    } else if (cur.x > r.right - 56) {
      dx = Math.min(14, Math.ceil((56 - (r.right - cur.x)) / 4));
    }
    const body = cur.colEl?.querySelector<HTMLElement>('.col-body');
    if (body) {
      const b = body.getBoundingClientRect();
      if (cur.y < b.top + 40) {
        dy = -10;
      } else if (cur.y > b.bottom - 40) {
        dy = 10;
      }
    }
    if (dx) {
      root.scrollLeft += dx;
    }
    if (dy && body) {
      body.scrollTop += dy;
    }
    if (dx || dy) {
      refresh();
    }
    phase.raf = requestAnimationFrame(loop);
  };
  const place = () => {
    const cur = session;
    const ghost = cur && ghostOf(cur);
    if (cur && ghost) {
      ghost.style.translate = `${cur.x - cur.offX}px ${cur.y - cur.offY}px`;
    }
  };

  /** pressed → dragging: lift a copy of the card under the pointer. */
  const begin = () => {
    const cur = session;
    if (!cur || cur.phase.kind !== 'pressed') {
      return;
    }
    window.clearTimeout(cur.phase.timer);
    const g = cur.el.cloneNode(true) as HTMLElement;
    ['data-card-id', 'tabindex'].forEach(a => g.removeAttribute(a));
    g.setAttribute('aria-hidden', 'true');
    g.classList.add('card-ghost');
    g.style.width = cur.w + 'px';
    g.style.height = cur.h + 'px';
    g.style.opacity = '';
    document.body.appendChild(g);
    cur.phase = { kind: 'dragging', ghost: g };
    place();
    requestAnimationFrame(() => g.classList.add('lift'));
    document.body.classList.add('dragging-card');
    haptic(8);
    d.setDrag({ kind: 'task', id: cur.id });
    cur.over = findOver();
    d.setOver(cur.over);
    loop();
  };
  const onMove = (e: PointerEvent) => {
    const cur = session;
    if (!cur || e.pointerId !== cur.pid) {
      return;
    }
    cur.x = e.clientX;
    cur.y = e.clientY;
    if (cur.phase.kind === 'pressed') {
      const dist = Math.hypot(cur.x - cur.sx, cur.y - cur.sy);
      if (cur.type === 'touch') {
        if (dist > 10) {
          teardown();
        }
      } else if (dist > 5) {
        begin();
      }

      return;
    }
    place();
    cur.vel.push(cur.x, cur.y);
    refresh();
  };
  const onUp = (e: PointerEvent) => {
    if (session && e.pointerId === session.pid) {
      finish(true);
    }
  };
  const onCancel = (e: PointerEvent) => {
    if (session && e.pointerId === session.pid) {
      finish(false);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && session?.phase.kind === 'dragging') {
      e.stopPropagation();
      finish(false);
    }
  };
  /** Ends the grab and removes its listeners. The ghost, if any, is left for finish to settle or remove. */
  const teardown = () => {
    const cur = session;
    if (!cur) {
      return;
    }
    if (cur.phase.kind === 'pressed') {
      window.clearTimeout(cur.phase.timer);
    } else if (cur.phase.raf) {
      cancelAnimationFrame(cur.phase.raf);
    }
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onCancel);
    removeEventListener('keydown', onKey, true);
    document.body.classList.remove('dragging-card');
    session = null;
  };

  const finish = (commit: boolean) => {
    const cur = session;
    if (!cur) {
      return;
    }
    const v = cur.vel.get();
    const over = cur.over;
    const ghost = ghostOf(cur);
    const from = [cur.x - cur.offX, cur.y - cur.offY];
    teardown();
    if (!ghost) {
      return;
    }
    lastDragEnd = Date.now();
    const L = d.latest();
    const task = L.tasks.find(t => t.id === cur.id);
    d.batch(() => {
      if (commit && over) {
        L.moveTask(cur.id, over.columnId, over.beforeId);
      }
      d.setDrag(null);
      d.setOver(null);
    });
    if (commit && over && task && task.columnId !== over.columnId) {
      L.toast(`Moved to ${L.columns.find(c => c.id === over.columnId)?.name ?? 'column'}`);
    }
    const target = d.root()?.querySelector<HTMLElement>(`[data-card-id="${cur.id}"]`);
    if (!target || reduceMotion()) {
      ghost.remove();

      return;
    }
    target.style.opacity = '0';
    const r = target.getBoundingClientRect();
    ghost.classList.remove('lift');
    ghost.classList.add('settling');
    const speed = Math.hypot(v[0], v[1]);
    const cancel = springAnimate({
      from,
      to: [r.left, r.top],
      velocity: v,
      damping: speed > 500 ? 0.8 : 1,
      response: 0.38,
      onFrame: p => {
        ghost.style.translate = `${p[0]}px ${p[1]}px`;
      },
      onDone: () => end(),
    });
    const end = () => {
      cancel();
      target.style.opacity = '';
      ghost.remove();
      if (settling === end) {
        settling = null;
      }
      haptic(4);
    };
    settling = end;
  };

  return {
    active: () => session?.phase.kind === 'dragging',
    grab(e: React.PointerEvent<HTMLElement>, id: string) {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      settling?.();
      if (session) {
        return;
      }
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      const cur: DragSession = {
        id,
        el,
        type: e.pointerType,
        pid: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        x: e.clientX,
        y: e.clientY,
        offX: e.clientX - r.left,
        offY: e.clientY - r.top,
        w: r.width,
        h: r.height,
        vel: new VelocityTracker(),
        over: null,
        phase: { kind: 'pressed' },
      };
      session = cur;
      addEventListener('pointermove', onMove);
      addEventListener('pointerup', onUp);
      addEventListener('pointercancel', onCancel);
      addEventListener('keydown', onKey, true);
      if (e.pointerType === 'touch') {
        // A touch that holds still for a moment lifts the card; moving first scrolls the page instead.
        cur.phase = {
          kind: 'pressed',
          timer: window.setTimeout(() => {
            if (session?.phase.kind === 'pressed') {
              begin();
            }
          }, 230),
        };
      }
    },
    destroy() {
      document.querySelectorAll('.card-ghost').forEach(n => n.remove());
      teardown();
    },
  };
}
