import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { fixturePeople, makeBoard, makeTask, type Task } from '@buxa/shared';
import { TaskCard } from '@/components/components/kanban/board';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('@buxa/middleware/hooks/useTaskCommands', () => ({
  useTaskCommands: () => ({ open() {}, duplicate() {}, moveTo() {}, toggleArchive() {}, remove() {} }),
}));

const project = makeBoard();
const task: Task = makeTask({
  id: 't-1',
  boardId: project.id,
  columnId: project.columns[1].id,
  title: 'Send welcome email',
  priority: 'high',
  assigneeId: fixturePeople[0].id,
  subtasks: [
    { id: 's1', title: 'a', done: true },
    { id: 's2', title: 'b', done: false },
  ],
  comments: [],
  archived: false,
});

describe('TaskCard', () => {
  beforeEach(() => {
    h.store = { userById: (id?: string | null) => fixturePeople.find(u => u.id === id), kindOf: () => 'open' };
  });

  it('is a focusable card labelled with the title, column, priority and assignee', () => {
    const html = renderToStaticMarkup(
      <TaskCard task={task} project={project} readOnly={false} dragging={false} onGrab={() => undefined} />,
    );
    expect(html).toContain('data-card-id="t-1"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain(
      `aria-label="Send welcome email. ${project.columns[1].name}. high priority. Assigned to ${fixturePeople[0].name.split(' ')[0]}."`,
    );
    expect(html).toContain('<h3>Send welcome email</h3>');
  });
  it('shows the subtask progress', () => {
    const html = renderToStaticMarkup(
      <TaskCard task={task} project={project} readOnly={false} dragging={false} onGrab={() => undefined} />,
    );
    expect(html).toContain('1/2');
  });
  it('marks a dragged card and an archived one', () => {
    const html = renderToStaticMarkup(
      <TaskCard task={{ ...task, archived: true }} project={project} readOnly dragging onGrab={() => undefined} />,
    );
    expect(html).toContain('is-dragging');
    expect(html).toContain('is-archived');
    expect(html).toContain('>Archived</span>');
  });
});
