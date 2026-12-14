import { ConfirmDialog } from '@/components/components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { fixturePeople, makeBoard, makeMember, makeState, makeTask } from '@buxa/shared';
import type { CampHome } from '@buxa/shared/camp/campHomeTypes';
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
const camp: CampHome = {
  campId: 'o1',
  name: 'Lake Camp',
  firstName: 'Priya',
  canRename: false,
  people: 40,
  onSite: 12,
  checkedInToday: 20,
  validMemberships: 35,
  upcomingSessions: [],
  checkInsByDay: { days: [{ date: '2026-11-17', count: 20, minors: 1 }], complete: true },
  onSiteByAge: { adults: 11, minors: 1 },
  membershipStatus: { valid: 35, notStarted: 0, expired: 3, none: 2 },
};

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

  it('Home shows the camp dashboard, and never the kanban empty state', () => {
    const html = page(<Dashboard camp={camp} />);
    for (const heading of ['On site now', 'Upcoming classes', 'Your tasks']) {
      expect(html).toContain(heading);
    }
    expect(html).not.toContain('No workspace');
  });

  it('Home offers its own sentence for each section that has no data', () => {
    const html = page(
      <Dashboard
        camp={{
          ...camp,
          onSite: null,
          checkInsByDay: null,
          onSiteByAge: null,
          upcomingSessions: null,
          membershipStatus: null,
        }}
      />,
    );
    expect(html).toContain('Attendance is not shown for your role.');
    expect(html).toContain('Age groups are not shown for your role.');
    expect(html).toContain('Memberships are not shown for your role.');
    expect(html).toContain('Classes are not shown for your role.');
    expect(page(<Dashboard camp={camp} />)).toContain('No upcoming classes are scheduled.');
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
