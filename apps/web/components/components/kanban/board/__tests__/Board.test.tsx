import { ConfirmDialog } from '@/components/components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { makeBoard, makeTask } from '@buxa/shared';
import { BoardView } from '@/components/components/kanban/board';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('@buxa/middleware/hooks/useTaskCommands', () => ({
  useTaskCommands: () => ({ open() {}, duplicate() {}, moveTo() {}, toggleArchive() {}, remove() {} }),
}));
vi.mock('@buxa/middleware/hooks/useBoardDnd', () => ({
  useBoardDnd: () => ({
    dnd: { mode: null, over: null, id: null },
    scroller: { current: null },
    grab: () => undefined,
    columnDrag: {
      over: () => undefined,
      drop: () => undefined,
      leave: () => undefined,
      start: () => undefined,
      end: () => undefined,
    },
  }),
}));

const project = makeBoard();
const tasks = [makeTask({ id: 't-1', boardId: project.id, columnId: 'c-todo' })];

describe('BoardView', () => {
  beforeEach(() => {
    h.store = { actions: {}, kindOf: () => 'open', userById: () => undefined };
  });

  it('shows one labelled column per project column, with the task count', () => {
    const html = renderToStaticMarkup(
      <UiProvider Dialog={ConfirmDialog}>
        <BoardView project={project} tasks={tasks} readOnly={false} manual />
      </UiProvider>,
    );
    expect(html).toContain(
      `aria-label="${project.columns[0].name}, ${tasks.filter(t => t.columnId === project.columns[0].id).length} tasks"`,
    );
    expect(html.match(/<section data-col-id=/g)).toHaveLength(project.columns.length);
    expect(html).toContain('Add column');
  });
  it('hides every change for read-only members', () => {
    const html = renderToStaticMarkup(
      <UiProvider Dialog={ConfirmDialog}>
        <BoardView project={project} tasks={tasks} readOnly manual={false} />
      </UiProvider>,
    );
    expect(html).not.toContain('Add column');
    expect(html).not.toContain('Add task');
  });
});
