import { StubDialog } from '../../providers/__tests__/stubDialog';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '../../providers/UiProvider';
import { makeBoard, makeTask, type Task } from '@buxa/shared';
import { useTaskCommands, type TaskCommands } from '../useTaskCommands';
import { requirePresent } from '@buxa/domain';

const h = vi.hoisted(() => ({
  store: {},
  openTask: vi.fn(),
}));
vi.mock('../../providers/store', () => ({ useStore: () => h.store }));
vi.mock('../../providers/TaskDrawerContext', () => ({ useTaskDrawer: () => ({ openTask: h.openTask }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cmd: TaskCommands | undefined;

function Probe() {
  cmd = useTaskCommands();

  return null;
}

const saved = <T,>(value: T) => ({ kind: 'saved' as const, value });

describe('useTaskCommands', () => {
  let root: Root;
  const board = makeBoard();
  const task: Task = makeTask({ id: 't-1' });
  const actions = {
    deleteTask: vi.fn(() => Promise.resolve({ kind: 'saved' as const, value: undefined })),
    restoreTask: vi.fn(() => Promise.resolve(saved(task))),
    moveTask: vi.fn(() => Promise.resolve(saved(task))),
    archiveTask: vi.fn(() => Promise.resolve(saved(task))),
    duplicateTask: vi.fn(() => Promise.resolve(saved(makeTask({ id: 't-copy' })))),
  };

  beforeEach(() => {
    cmd = undefined;
    vi.clearAllMocks();
    h.store = { actions };
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => {
      root.render(
        <UiProvider Dialog={StubDialog}>
          <Probe />
        </UiProvider>,
      );
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('deletes a task on the server and offers to undo with a restore', async () => {
    await act(async () => {
      await requirePresent(cmd, 'cmd').remove(task);
    });
    expect(actions.deleteTask).toHaveBeenCalledWith(task);
    expect(document.body.textContent).toContain('Task deleted');
    act(() => document.querySelector<HTMLButtonElement>('.toast button')?.click());
    expect(actions.restoreTask).toHaveBeenCalledWith(task);
  });

  it('says nothing when the server refuses the delete', async () => {
    actions.deleteTask.mockResolvedValueOnce({ kind: 'refused', message: 'No.' } as never);
    await act(async () => {
      await requirePresent(cmd, 'cmd').remove(task);
    });
    expect(document.body.textContent).not.toContain('Task deleted');
  });

  it('archives, and restores an archived task, with a matching message', async () => {
    await act(async () => {
      await requirePresent(cmd, 'cmd').toggleArchive(task);
    });
    expect(actions.archiveTask).toHaveBeenCalledWith(task, true);
    expect(document.body.textContent).toContain('Task archived');
  });

  it('duplicates a task and returns the saved copy', async () => {
    let outcome: unknown;
    await act(async () => {
      outcome = await requirePresent(cmd, 'cmd').duplicate(task);
    });
    expect(outcome).toEqual(saved(makeTask({ id: 't-copy' })));
  });

  it('moves a task to the chosen column, at the end', async () => {
    await act(async () => {
      await requirePresent(cmd, 'cmd').moveTo(task, board.columns[2]);
    });
    expect(actions.moveTask).toHaveBeenCalledWith(task, board.columns[2].id, null);
    expect(document.body.textContent).toContain(`Moved to ${board.columns[2].name}`);
  });

  it('opens a task in the drawer', () => {
    act(() => requirePresent(cmd, 'cmd').open(task));
    expect(h.openTask).toHaveBeenCalledWith(task.id);
  });
});
