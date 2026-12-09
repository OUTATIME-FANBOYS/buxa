import { StubDialog } from '../../providers/__tests__/stubDialog';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '../../providers/UiProvider';
import { fixturePeople, makeBoard, makeColumn, makeTask, type Task } from '@buxa/shared';
import { useTaskDraft, type TaskDraft } from '../useTaskDraft';
import { requirePresent } from '@buxa/domain';

const h = vi.hoisted(() => ({ store: {}, openTask: vi.fn() }));
vi.mock('../../providers/store', () => ({ useStore: () => h.store }));
vi.mock('../../providers/TaskDrawerContext', () => ({ useTaskDrawer: () => ({ openTask: h.openTask }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const board = makeBoard({ id: 'b-a' });
const other = makeBoard({
  id: 'b-b',
  name: 'Other',
  columns: [makeColumn('c-b1', 'Start', 'open'), makeColumn('c-b2', 'End', 'done')],
});
let d: TaskDraft | undefined;

function Probe({ task }: { task: Task | null }) {
  d = useTaskDraft(task, [board], { columnId: board.columns[1].id });

  return null;
}

/** A new task that may go to any of the camp's boards, as the Calendar opens it. */
function PickerProbe() {
  d = useTaskDraft(null, [board, other]);

  return null;
}

const actionsMock = () => (h.store as { actions: Record<string, ReturnType<typeof vi.fn>> }).actions;

describe('useTaskDraft', () => {
  let root: Root;
  beforeEach(() => {
    d = undefined;
    vi.clearAllMocks();
    h.store = {
      me: fixturePeople[0],
      holdRefresh: () => () => {},
      actions: {
        createTask: vi.fn(() => Promise.resolve({ kind: 'saved', value: makeTask({ id: 't-new' }) })),
        updateTask: vi.fn(() => Promise.resolve({ kind: 'saved', value: makeTask() })),
      },
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  const renderProbe = (el: React.ReactElement) =>
    act(() => {
      root.render(<UiProvider Dialog={StubDialog}>{el}</UiProvider>);
    });

  it('starts a new task in the column it was opened from, assigned to the signed-in person', () => {
    renderProbe(<Probe task={null} />);
    expect(requirePresent(d, 'd').isNew).toBe(true);
    expect(requirePresent(d, 'd').columnId).toBe(board.columns[1].id);
    expect(requirePresent(d, 'd').assignee).toBe(fixturePeople[0].id);
  });

  it('will not create a task without a title, and says why', async () => {
    renderProbe(<Probe task={null} />);
    await act(async () => {
      await requirePresent(d, 'd').create();
    });
    expect(requirePresent(d, 'd').errs.title).toBeTruthy();
    expect(actionsMock().createTask).not.toHaveBeenCalled();
  });

  it('creates a task on the board with the entered title, then opens the saved task', async () => {
    renderProbe(<Probe task={null} />);
    act(() => requirePresent(d, 'd').setTitle('Pack the first-aid kit'));
    await act(async () => {
      await requirePresent(d, 'd').create();
    });
    expect(actionsMock().createTask).toHaveBeenCalledWith(
      'b-a',
      expect.objectContaining({ title: 'Pack the first-aid kit', columnId: board.columns[1].id }),
    );
    expect(h.openTask).toHaveBeenCalledWith('t-new');
  });

  it('keeps the typed title and does not open anything when the create is refused', async () => {
    actionsMock().createTask.mockResolvedValueOnce({ kind: 'refused', message: 'Nope.' });
    renderProbe(<Probe task={null} />);
    act(() => requirePresent(d, 'd').setTitle('Keep me'));
    await act(async () => {
      await requirePresent(d, 'd').create();
    });
    expect(requirePresent(d, 'd').title).toBe('Keep me');
    expect(h.openTask).not.toHaveBeenCalled();
  });

  it('writes a saved task’s title through to the server when it is left', () => {
    const task = makeTask({ id: 't-1', title: 'Old' });
    renderProbe(<Probe task={task} />);
    act(() => requirePresent(d, 'd').setTitle('A new title'));
    act(() => requirePresent(d, 'd').commitTitle());
    expect(actionsMock().updateTask).toHaveBeenCalledWith(task, { title: 'A new title' });
  });

  it('has no board until one is chosen, when the camp has more than one', () => {
    renderProbe(<PickerProbe />);
    expect(requirePresent(d, 'd').project).toBeNull();
    expect(requirePresent(d, 'd').columnId).toBe('');
  });

  it('resets the status to the first column of the chosen board', () => {
    renderProbe(<PickerProbe />);
    act(() => requirePresent(d, 'd').chooseProject(other.id));
    expect(requirePresent(d, 'd').project?.id).toBe(other.id);
    expect(requirePresent(d, 'd').columnId).toBe('c-b1');
  });

  it('will not create a task until a board is chosen, and says so', async () => {
    renderProbe(<PickerProbe />);
    act(() => requirePresent(d, 'd').setTitle('Book the minibus'));
    await act(async () => {
      await requirePresent(d, 'd').create();
    });
    expect(requirePresent(d, 'd').errs.project).toBeTruthy();
    expect(actionsMock().createTask).not.toHaveBeenCalled();
  });

  it('creates the task on the chosen board', async () => {
    renderProbe(<PickerProbe />);
    act(() => requirePresent(d, 'd').chooseProject(other.id));
    act(() => requirePresent(d, 'd').setTitle('Book the minibus'));
    await act(async () => {
      await requirePresent(d, 'd').create();
    });
    expect(actionsMock().createTask).toHaveBeenCalledWith('b-b', expect.objectContaining({ columnId: 'c-b1' }));
  });
});
