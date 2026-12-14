import { ConfirmDialog } from '@/components/components';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { fixturePeople, makeBoard, makeState, makeTask } from '@buxa/shared';
import { TaskForm } from '@/components/components/kanban/drawer';
import { requirePresent } from '@buxa/domain';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('@buxa/middleware/hooks/useTaskCommands', () => ({
  useTaskCommands: () => ({ open() {}, duplicate() {}, moveTo() {}, toggleArchive() {}, remove() {} }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const project = makeBoard();
const second = makeBoard({ id: 'b-second', name: 'Second board' });
const task0 = makeTask({ id: 't-1', boardId: project.id });

describe('TaskForm', () => {
  let root: Root;
  beforeEach(() => {
    h.store = {
      actions: { createTask: vi.fn(() => 't-new'), updateTask: vi.fn() },
      holdRefresh: () => () => {},
      readOnly: false,
      canEditProject: () => true,
      members: [],
      userById: () => undefined,
      me: fixturePeople[0],
      kindOf: () => 'open',
      wsTasks: [task0],
      s: makeState({ boards: [project, second], tasks: [task0] }),
      project,
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('opens a new task as a drawer with a title box and a Create action', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <TaskForm task={null} projects={[project]} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    const dialog = requirePresent(
      document.querySelector('[role="dialog"]'),
      'document.querySelector(\'[role="dialog"]\')',
    );
    expect(dialog.className).toContain('drawer');
    expect(dialog.querySelector('#drawer-title')?.getAttribute('placeholder')).toBe('Task title');
    expect(dialog.textContent).toContain('New task');
    expect(dialog.querySelector('.sticky-foot')).not.toBeNull();
  });
  it('locks the whole form for read-only members', () => {
    h.store = { ...h.store, readOnly: true, canEditProject: () => false };
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <TaskForm task={task0} projects={[project]} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    const fieldset = requirePresent(document.querySelector('fieldset'), "document.querySelector('fieldset')");
    expect(fieldset.disabled).toBe(true);
  });
  it('locks a task whose project the person may only view, even when the camp lets them edit elsewhere', () => {
    h.store = { ...h.store, readOnly: false, canEditProject: (id?: string | null) => id !== project.id };
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <TaskForm task={task0} projects={[project, second]} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    const fieldset = requirePresent(document.querySelector('fieldset'), "document.querySelector('fieldset')");
    expect(fieldset.disabled).toBe(true);
  });
  it('asks for a project on a new task from the Calendar, with no project chosen yet', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <TaskForm task={null} projects={[project, second]} chooseProject onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    const dialog = requirePresent(document.querySelector('[role="dialog"]'), 'dialog');
    expect(dialog.textContent).toContain('Choose a project');
    expect(dialog.textContent).toContain('New task');
  });
  it('shows no project field on a board’s new task', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <TaskForm task={null} projects={[project]} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    const dialog = requirePresent(document.querySelector('[role="dialog"]'), 'dialog');
    expect(dialog.textContent).not.toContain('Choose a project');
  });
});
