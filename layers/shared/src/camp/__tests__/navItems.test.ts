import { describe, expect, it } from 'vitest';
import { holdsAction, ORG_ACCESS_KEYS, type Role } from '@buxa/domain';
import { ROUTES } from '../../config/routes';
import {
  CAMP_NAV,
  CAMP_NAV_GROUPS,
  isActive,
  navFor,
  navGroupsFor,
  navViewerOf,
  PARENT_NAV_GROUPS,
  type NavGroup,
} from '../navItems';

/** The sidebar viewer for an access level (no instructor view unless asked). */
const viewer = (role: Role, teaching = false) => navViewerOf({ role, instructor: teaching });
/** Whether a sidebar item is shown to an access level, the way the server builds the viewer. */
const shownTo = (role: Role, item: (typeof CAMP_NAV)[number]) =>
  (item.portals ?? ['camp']).includes('camp') && (!item.requires || holdsAction({ role }, item.requires));
const hrefs = (role: Role) => navFor(viewer(role)).map(item => item.href);
const groupLabels = (groups: readonly NavGroup[]) => groups.map(group => group.label);

describe('the sidebar groups', () => {
  it('puts Home first, then operations, work and admin, in that order', () => {
    expect(groupLabels(CAMP_NAV_GROUPS)).toEqual(['', 'Operations', 'Work', 'Admin']);
  });

  it('lists the items of each group in order', () => {
    expect(CAMP_NAV_GROUPS.map(group => group.items.map(item => item.label))).toEqual([
      ['Home', 'Home', 'Ask Buxa'],
      ['Sessions', 'My classes', 'Students', 'Registration', 'Waivers', 'Attendance', 'Check-in', 'On site'],
      ['My tasks', 'Projects', 'Boards', 'Calendar', 'Stats'],
      ['People', 'Team access', 'Agents'],
    ]);
  });

  it('nests Boards and Calendar under Projects, and gives Attendance its own icon', () => {
    const byLabel = (label: string) => CAMP_NAV.find(item => item.label === label);
    expect(byLabel('Boards')?.under).toBe(ROUTES.projects);
    expect(byLabel('Calendar')?.under).toBe(ROUTES.projects);
    expect(byLabel('Projects')?.under).toBeUndefined();
    expect(byLabel('Attendance')?.icon).toBe('clipboard-check');
    expect(byLabel('Check-in')?.under).toBe(ROUTES.attendance);
    expect(byLabel('On site')?.under).toBe(ROUTES.attendance);
    expect(byLabel('Attendance')?.under).toBeUndefined();
    expect(byLabel('Registration')?.icon).toBe('list');
  });

  it('keeps Registration under Sessions, and has no separate Holds item (holds live on each session)', () => {
    const byLabel = (label: string) => CAMP_NAV.find(item => item.label === label);
    expect(byLabel('Registration')).toMatchObject({ href: ROUTES.registration, under: ROUTES.sessions });
    expect(byLabel('Holds')).toBeUndefined();
  });

  it('does not list Settings or Help in the sidebar: they live in the profile menu', () => {
    for (const href of [ROUTES.settings, ROUTES.help]) {
      expect(CAMP_NAV.map(item => item.href)).not.toContain(href);
      expect(hrefs('owner')).not.toContain(href);
    }
  });

  it('keeps every route in one place: the nav links only to known routes, and the old kanban address is gone', () => {
    const known: readonly string[] = Object.values(ROUTES);
    for (const item of CAMP_NAV) {
      expect(known).toContain(item.href);
    }
    expect(hrefs('owner')).not.toContain('/kanban');
  });

  it('gives Work and Admin items without a permission, and camp items the permission they had before', () => {
    const requires = Object.fromEntries(CAMP_NAV.map(item => [item.label, item.requires]));
    expect(requires).toMatchObject({
      'Check-in': 'attendance:record',
      'On site': 'attendance:read',
      People: 'people:read',
      Attendance: 'attendance:read',
      Sessions: 'events:read',
      Registration: 'registration:read',
      'Team access': 'members:read',
      Home: undefined,
      'My tasks': undefined,
      Projects: undefined,
      Stats: 'audit:read',
    });
  });
});

describe('navFor', () => {
  it('shows every item to staff and above that holds its permission; a viewer sees no attendance items (check-in, on site, attendance)', () => {
    // The instructor view has its own short sidebar (see teacherNav.test.ts), and My classes is theirs alone, so neither is in this list.
    // Stats needs audit:read, which only admin and owner hold, so staff see every other item.
    for (const role of ORG_ACCESS_KEYS.filter(r => r !== 'viewer')) {
      const expected = CAMP_NAV.filter(item => !item.assistant && !item.agentScreens && shownTo(role, item)).map(
        item => item.href,
      );
      expect(hrefs(role)).toEqual(expected);
    }
    expect(hrefs('staff')).not.toContain(ROUTES.stats);
    expect(hrefs('admin')).toContain(ROUTES.stats);
    expect(hrefs('owner')).toContain(ROUTES.stats);
    const attendance: string[] = [ROUTES.checkIn, ROUTES.onSite, ROUTES.attendance, ROUTES.registration];
    expect(hrefs('viewer')).toEqual(
      CAMP_NAV.filter(
        item => !item.assistant && !item.agentScreens && shownTo('viewer', item) && !attendance.includes(item.href),
      ).map(item => item.href),
    );
  });

  it('shows only items needing no permission when there is no camp yet', () => {
    expect(navFor(null).map(item => item.href)).toEqual([
      ROUTES.camp,
      ROUTES.tasks,
      ROUTES.projects,
      ROUTES.boards,
      ROUTES.calendar,
    ]);
  });

  it('hides an item from a role that lacks its permission, and keeps the rest', () => {
    const items = [
      { href: ROUTES.people, label: 'People', icon: 'users', requires: 'people:read' },
      { href: ROUTES.help, label: 'Help', icon: 'help' },
    ] as const;
    expect(navFor(null, items).map(i => i.label)).toEqual(['Help']);
    expect(navFor(viewer('viewer'), items).map(i => i.label)).toEqual(['People', 'Help']);
  });

  it('works on any item list, so another layout can bring its own', () => {
    const own = [{ href: ROUTES.camp, label: 'Home', icon: 'home' }] as const;
    expect(navFor(null, own)).toEqual(own);
  });
});

describe('navGroupsFor', () => {
  it('keeps the group order and drops a group with nothing left to show', () => {
    expect(groupLabels(navGroupsFor(null))).toEqual(['', 'Work']);
    expect(groupLabels(navGroupsFor(viewer('owner')))).toEqual(['', 'Operations', 'Work', 'Admin']);
    const onlyPermitted = [
      { label: 'Gated', items: [{ href: ROUTES.people, label: 'People', icon: 'users', requires: 'people:read' }] },
      { label: 'Open', items: [{ href: ROUTES.help, label: 'Help', icon: 'help' }] },
    ] as const satisfies readonly NavGroup[];
    expect(groupLabels(navGroupsFor(null, onlyPermitted))).toEqual(['Open']);
  });
});

describe('isActive', () => {
  const home = { href: ROUTES.camp, exact: true };
  const members = { href: ROUTES.members };

  it('matches an exact item only on its own address', () => {
    expect(isActive(ROUTES.camp, home)).toBe(true);
    expect(isActive(ROUTES.tasks, home)).toBe(false);
  });

  it('matches a non-exact item on its address and beneath it, not on a look-alike', () => {
    expect(isActive(ROUTES.members, members)).toBe(true);
    expect(isActive(`${ROUTES.members}/42`, members)).toBe(true);
    expect(isActive(`${ROUTES.members}ship`, members)).toBe(false);
  });
});

describe('the first item and the groups, per viewer', () => {
  const rows = [
    {
      who: 'owner',
      viewer: navViewerOf({ role: 'owner', instructor: false }),
      groups: ['', 'Operations', 'Work', 'Admin'],
    },
    {
      who: 'admin',
      viewer: navViewerOf({ role: 'admin', instructor: false }),
      groups: ['', 'Operations', 'Work', 'Admin'],
    },
    {
      who: 'staff',
      viewer: navViewerOf({ role: 'staff', instructor: false }),
      groups: ['', 'Operations', 'Work', 'Admin'],
    },
    {
      who: 'plain viewer',
      viewer: navViewerOf({ role: 'viewer', instructor: false }),
      groups: ['', 'Operations', 'Work', 'Admin'],
    },
    {
      who: 'teacher with board access, portal on',
      viewer: navViewerOf({ role: 'viewer', instructor: true, options: ['projects.read'] }, true),
      groups: ['', 'Operations', 'Work'],
    },
    {
      who: 'teacher without board access, portal on',
      viewer: navViewerOf({ role: 'viewer', instructor: true, options: [] }, true),
      groups: ['', 'Operations'],
    },
  ] as const;

  it.each(rows)('$who: Home is first, then the groups they may see', ({ viewer, groups }) => {
    const shown = navGroupsFor(viewer);
    expect(shown[0]?.items[0]?.label).toBe('Home');
    expect(groupLabels(shown)).toEqual(groups);
  });

  it('guardian only: the first item is the guardian home (My children), and the groups are the guardian ones', () => {
    expect(PARENT_NAV_GROUPS[0]?.items[0]).toMatchObject({ href: ROUTES.parent, label: 'My children' });
    expect(groupLabels(PARENT_NAV_GROUPS)).toEqual(['', 'Family']);
  });
});

describe('the Ask Buxa entry', () => {
  it('is its own row after Home, and only for a person who has the assistant switched on', () => {
    const items = (assistant: boolean) => navFor(navViewerOf({ role: 'admin' }, false, assistant));

    expect(items(false).map(item => item.label)).not.toContain('Ask Buxa');
    expect(items(true).slice(0, 2)).toMatchObject([{ label: 'Home' }, { label: 'Ask Buxa', icon: 'ask-buxa' }]);
    expect(items(true)[1]?.under).toBeUndefined();
    const teacher = navFor(navViewerOf({ role: 'viewer', instructor: true }, false, true));
    expect(teacher.find(item => item.label === 'Ask Buxa')?.under).toBeUndefined();
  });
});

describe('the volunteer sidebar (#608)', () => {
  const hrefs = (volunteer: 'check_in' | 'no_check_in') =>
    navFor(navViewerOf({ role: 'viewer', volunteer })).map(item => item.href);

  it('is Home, Check-in and On site', () => {
    expect(hrefs('check_in')).toEqual([ROUTES.camp, ROUTES.checkIn, ROUTES.onSite]);
  });

  it('is Home alone for a volunteer who may not check in', () => {
    expect(hrefs('no_check_in')).toEqual([ROUTES.camp]);
  });
});
