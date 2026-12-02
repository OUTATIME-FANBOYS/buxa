// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createDrag, justDragged } from '../cardDrag';

const deps = () => ({
  root: () => null,
  setDrag: vi.fn(),
  setOver: vi.fn(),
  latest: () => ({ moveTask: vi.fn(), tasks: [], manual: true, columns: [], toast: vi.fn() }),
  batch: (fn: () => void) => fn(),
});

describe('card drag', () => {
  it('is not active until a card is lifted, and no card counts as just dragged at start', () => {
    const drag = createDrag(deps());
    expect(drag.active()).toBe(false);
    expect(justDragged()).toBe(false);
    drag.destroy();
  });

  it('ignores a secondary mouse button, so a right click never starts a drag', () => {
    const drag = createDrag(deps());
    const el = document.createElement('article');
    document.body.appendChild(el);
    const event = {
      pointerType: 'mouse',
      button: 2,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      currentTarget: el,
    } as unknown as React.PointerEvent<HTMLElement>;
    drag.grab(event, 'task-1');
    expect(drag.active()).toBe(false);
    drag.destroy();
    el.remove();
  });

  it('removes any ghost left behind when destroyed', () => {
    const drag = createDrag(deps());
    const ghost = document.createElement('div');
    ghost.className = 'card-ghost';
    document.body.appendChild(ghost);
    drag.destroy();
    expect(document.querySelector('.card-ghost')).toBeNull();
  });

  describe('phases of one grab', () => {
    const press = (pointerType: string, x = 10, y = 10) => {
      const el = document.createElement('article');
      el.setAttribute('data-card-id', 'c1');
      document.body.appendChild(el);
      const event = { pointerType, button: 0, pointerId: 7, clientX: x, clientY: y, currentTarget: el };

      return { el, event };
    };
    const move = (x: number, y: number) =>
      window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 7, clientX: x, clientY: y }));
    const ghosts = () => document.querySelectorAll('.card-ghost').length;

    it('stays pressed for a small mouse movement, then lifts a ghost past the threshold', () => {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const drag = createDrag(deps());
      const { event } = press('mouse');
      drag.grab(event as never, 'c1');
      move(12, 12);
      expect(drag.active()).toBe(false);
      expect(ghosts()).toBe(0);
      move(30, 30);
      expect(drag.active()).toBe(true);
      expect(ghosts()).toBe(1);
      drag.destroy();
      vi.unstubAllGlobals();
    });

    it('a touch that moves before its hold timer cancels the press and never lifts', () => {
      vi.useFakeTimers();
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const drag = createDrag(deps());
      const { event } = press('touch');
      drag.grab(event as never, 'c1');
      move(40, 10);
      vi.advanceTimersByTime(300);
      expect(drag.active()).toBe(false);
      expect(ghosts()).toBe(0);
      drag.destroy();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('a touch that holds still lifts the card when its timer fires', () => {
      vi.useFakeTimers();
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const drag = createDrag(deps());
      const { event } = press('touch');
      drag.grab(event as never, 'c1');
      expect(drag.active()).toBe(false);
      vi.advanceTimersByTime(230);
      expect(drag.active()).toBe(true);
      expect(ghosts()).toBe(1);
      drag.destroy();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('Escape cancels a lifted drag and removes its ghost without moving the card', () => {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const setDrag = vi.fn();
      const moveTask = vi.fn();
      const drag = createDrag({
        ...deps(),
        setDrag,
        latest: () => ({ moveTask, tasks: [], manual: true, columns: [], toast: vi.fn() }),
      });
      const { event } = press('mouse');
      drag.grab(event as never, 'c1');
      move(30, 30);
      expect(drag.active()).toBe(true);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(drag.active()).toBe(false);
      expect(ghosts()).toBe(0);
      expect(moveTask).not.toHaveBeenCalled();
      expect(setDrag).toHaveBeenLastCalledWith(null);
      drag.destroy();
      vi.unstubAllGlobals();
    });
  });
});
