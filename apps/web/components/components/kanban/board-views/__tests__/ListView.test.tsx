import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { fixturePeople, makeBoard, makeTask } from '@buxa/shared';
import { ListView } from '@/components/components/kanban/board-views';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));

const board = makeBoard();
const tasks = [
  makeTask({ id: 't-1', boardId: board.id, columnId: 'c-todo', title: 'Write the schedule' }),
  makeTask({ id: 't-2', boardId: board.id, columnId: 'c-doing', title: 'Book the hall' }),
  makeTask({ id: 't-3', boardId: board.id, columnId: 'c-done', title: 'Print the forms' }),
];

describe('ListView', () => {
  beforeEach(() => {
    h.store = {
      actions: {},
      userById: (id?: string | null) => fixturePeople.find(u => u.id === id),
      kindOf: () => 'open',
    };
  });

  it('says there is nothing to show when no task matches', () => {
    expect(renderToStaticMarkup(<ListView tasks={[]} projects={[board]} isReadOnly={() => false} />)).toContain(
      'No tasks to show',
    );
  });

  it('lists each task as a row, with sortable column headers', () => {
    const html = renderToStaticMarkup(<ListView tasks={tasks} projects={[board]} isReadOnly={() => false} />);
    expect(html).toContain('<table');
    expect(html).toContain('aria-sort="none"');
    expect(html.match(/<tr[ >]/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain(tasks[0].title);
  });

  it('makes the completion box read-only for read-only members', () => {
    const html = renderToStaticMarkup(
      <ListView tasks={tasks.slice(0, 1)} projects={[board]} isReadOnly={() => true} />,
    );
    expect(html).toContain('disabled=""');
  });
});
