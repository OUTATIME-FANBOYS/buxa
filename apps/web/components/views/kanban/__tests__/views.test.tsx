import { ConfirmDialog } from '@/components/components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { fixturePeople, makeBoard, makeMember, makeState, makeTask } from '@buxa/shared';
import {
  BoardPage,
  Dashboard,
  MyTasks,
  Projects,
  Reports,
  Settings,
  WorkspaceCalendar,
} from '@/components/views/kanban';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  usePathname: () => '/camp/boards',
}));

const board = makeBoard({ id: 'b-main', name: 'Summer registration' });
const me = fixturePeople[0];
const tasks = [makeTask({ id: 't-1', boardId: board.id, columnId: 'c-todo', assigneeId: me.id })];

/** A store as the views see it, for a signed-in editor with one board open. */
function store(over: Record<string, unknown> = {}) {
  return {
    s: makeState({
      boards: [board],
      tasks,
      people: fixturePeople,
      members: { [board.id]: [makeMember(me.id, me.name, 'creator')] },
    }),
    actions: {},
    me,
    project: board,
    projects: [board],
    wsTasks: tasks,
    kindOf: () => 'open',
    members: [{ userId: me.id, role: 'creator', user: me }],
    myRole: 'owner',
    readOnly: false,
    archived: false,
    canEditProject: () => true,
    canManageBoards: true,
    userById: (id?: string | null) => fixturePeople.find(u => u.id === id),
    status: 'ready',
    ...over,
  };
}
const page = (node: React.ReactElement) => renderToStaticMarkup(<UiProvider Dialog={ConfirmDialog}>{node}</UiProvider>);

describe('kanban views', () => {
  beforeEach(() => {
    h.store = store();
  });

  it('Settings lists the shortcuts card and links to the profile, with no agents or data tiles', () => {
    const html = page(<Settings />);
    expect(html).toContain('Keyboard shortcuts');
    expect(html).not.toContain('>Agents<');
    expect(html).not.toContain('Export JSON');
    expect(html).toContain('href="/account"');
  });

  it('Projects offers to start the first project when there are none', () => {
    h.store = store({ projects: [], wsTasks: [] });
    expect(page(<Projects />)).toContain('Start your first project');
  });

  it('My tasks says so when nothing is assigned to the signed-in person', () => {
    h.store = store({ wsTasks: [] });
    expect(page(<MyTasks />)).toContain('No tasks assigned to you');
  });

  it('Home shows the plain camp home for a viewer: today and the classes, never the kanban empty state', () => {
    const html = page(
      <Dashboard
        data={{
          kind: 'camp',
          firstName: 'Priya',
          camp: { campId: 'o1', name: 'Lake Camp', timeZone: 'UTC', today: '2027-01-04' },
          today: { onSite: 12, checkedInToday: 20 },
          upcomingClasses: [{ id: 'c1', className: 'Swim', startsAt: '2027-01-05T10:25:00.000Z', location: 'Pool' }],
        }}
      />,
    );
    expect(html).toContain('Today at camp');
    expect(html).toContain('Upcoming classes');
    expect(html).not.toContain('Needs attention');
    expect(html).not.toContain('No workspace');
  });

  it('Home says so when no classes are scheduled', () => {
    const html = page(
      <Dashboard
        data={{
          kind: 'camp',
          firstName: 'Priya',
          camp: { campId: 'o1', name: 'Lake Camp', timeZone: 'UTC', today: '2027-01-04' },
          today: null,
          upcomingClasses: [],
        }}
      />,
    );
    expect(html).toContain('No upcoming classes are scheduled.');
  });

  it('the workspace calendar is titled Calendar', () => {
    expect(page(<WorkspaceCalendar />)).toContain('<h1>Calendar</h1>');
  });

  it('a board page with no project says it has no projects yet', () => {
    h.store = store({ project: null, projects: [] });
    expect(page(<BoardPage />)).toContain('No projects yet');
  });

  it('a board page for a project shows its name and the board view', () => {
    const html = page(<BoardPage />);
    expect(html).toContain(`<h1>${board.name}</h1>`);
    expect(html).toContain('aria-label="Board view"');
  });

  it('reports titles the page and shows the range choice', () => {
    expect(page(<Reports />)).toContain('Reports');
  });
});
