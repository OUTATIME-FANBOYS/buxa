import { StubDialog } from '../../providers/__tests__/stubDialog';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '../../providers/UiProvider';
import { makeBoard, makeTask } from '@buxa/shared';
import { useBoardDnd } from '../useBoardDnd';
import { requirePresent } from '@buxa/domain';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('../../providers/store', () => ({ useStore: () => h.store }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Api = ReturnType<typeof useBoardDnd>;
let api: Api | undefined;
const board = makeBoard();
const tasks = [makeTask({ id: 't-1' }), makeTask({ id: 't-2', title: 'Second' })];

function Probe() {
  api = useBoardDnd(board, tasks, true);

  return null;
}

describe('useBoardDnd', () => {
  let root: Root;
  beforeEach(() => {
    api = undefined;
    h.store = { actions: { moveTask: vi.fn(), moveColumn: vi.fn() } };
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() =>
      root.render(
        <UiProvider Dialog={StubDialog}>
          <Probe />
        </UiProvider>,
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('starts idle, with a scroller and handlers for cards and columns', () => {
    expect(requirePresent(api, 'api').dnd.mode).toBe('idle');
    expect(requirePresent(api, 'api').scroller).toBeTruthy();
    expect(typeof requirePresent(api, 'api').grab).toBe('function');
    expect(typeof requirePresent(api, 'api').columnDrag.start).toBe('function');
    expect(typeof requirePresent(api, 'api').columnDrag.drop).toBe('function');
  });
});
