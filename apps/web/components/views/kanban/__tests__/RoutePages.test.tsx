import { ConfirmDialog } from '@/components/components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { makeState } from '@buxa/shared';
import { BoardsPage, HomePage, ProjectsPage, SettingsPage } from '@/components/views/kanban';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  usePathname: () => '/camp',
}));

describe('kanban route pages', () => {
  beforeEach(() => {
    h.store = {
      s: makeState({ boards: [] }),
      actions: {},
      project: null,
      projects: [],
      wsTasks: [],
      kindOf: () => 'open',
      me: null,
      members: [],
      myRole: 'viewer',
      readOnly: true,
      canEditProject: () => false,
      canManageBoards: false,
      userById: () => undefined,
      status: 'ready',
    };
  });

  it('the home page renders the plain camp home for a viewer', () => {
    const home = renderToStaticMarkup(
      <UiProvider Dialog={ConfirmDialog}>
        <HomePage
          data={{
            kind: 'camp',
            firstName: 'Priya',
            camp: { campId: 'o1', name: 'Lake Camp', timeZone: 'UTC', today: '2027-01-04' },
            today: { onSite: 0, checkedInToday: 0 },
            upcomingClasses: [],
          }}
        />
      </UiProvider>,
    );
    expect(home).toContain('Today at camp');
    expect(home).toContain('No upcoming classes are scheduled.');
    expect(home).not.toContain('Needs attention');
    expect(home).not.toContain('No workspace');
  });

  it('the boards page asks for a project when there are none', () => {
    expect(
      renderToStaticMarkup(
        <UiProvider Dialog={ConfirmDialog}>
          <BoardsPage />
        </UiProvider>,
      ),
    ).toContain('No projects yet');
  });

  it('the projects and settings pages render their views', () => {
    expect(
      renderToStaticMarkup(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectsPage />
        </UiProvider>,
      ),
    ).toContain('<h1>Projects</h1>');
    expect(
      renderToStaticMarkup(
        <UiProvider Dialog={ConfirmDialog}>
          <SettingsPage />
        </UiProvider>,
      ),
    ).toContain('<h1>Settings</h1>');
  });
});
