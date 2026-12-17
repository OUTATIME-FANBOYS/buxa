import type { Action, Role } from '@buxa/domain';
import { ROUTES, type RoutePath } from '../config/routes';
import { roleAllows } from './abilities';

export interface NavItem {
  href: RoutePath;
  label: string;
  icon: string;
  /** Highlight for this address only, not for pages beneath it. */
  exact?: boolean;
  /**
   * Shown only to roles granted this action. Absent: shown to everyone, including someone with no camp yet.
   * Work and Admin items have no permission model yet, so they are absent here: access control for them is not built yet.
   */
  requires?: Action;
  /** Hidden in the instructor view (a viewer whose person is an instructor), whatever else it is granted. */
  hiddenWhenTeaching?: boolean;
  /** Shown only in the instructor view, which shows nothing else (the teaching sidebar is My classes alone). */
  teachingOnly?: boolean;
  /** In the instructor view, shown only to a teacher the admin gave project access (the projects.read option). Elsewhere, shown as normal. */
  projectAccess?: boolean;
  /**
   * In the instructor view, shown only to a teacher with check-in (the instructor.check_in_out option). Elsewhere, hidden: staff have
   * Attendance instead. Like projectAccess, the item carries the option's flag and the viewer says whether it holds it.
   */
  checkInAccess?: boolean;
  /**
   * Also shown in the instructor view to a teacher with check-in (the instructor.check_in_out option), where the option stands in for
   * `requires`. Elsewhere it is shown as normal. The server still scopes the page to the teacher's own campers.
   */
  teacherCheckIn?: boolean;
  /** The item is a child of the item at this address: the sidebar shows it indented, just below its parent. */
  under?: RoutePath;
}

export interface NavGroup {
  /** The heading above the group. Empty for the group that holds Home. */
  label: string;
  items: readonly NavItem[];
  /** Hidden in the instructor view, which sees its own class screens only. */
  hiddenWhenTeaching?: boolean;
  /** In the instructor view, shown only to a teacher with project access. Its items must also be marked `projectAccess`. */
  projectAccess?: boolean;
}

/**
 * Who is looking at the sidebar: their access level, and whether they are in the instructor view (an instructor with viewer access).
 * `projectAccess` is true when a teaching-view person may read the project boards (the projects.read option).
 */
export interface NavViewer {
  role: Role;
  teaching?: boolean;
  projectAccess?: boolean;
  /** `checkInAccess` is true when a teaching-view person holds the check-in option (instructor.check_in_out). */
  checkInAccess?: boolean;
}

/** The one sidebar, defined once. Groups appear in this order, and so do their items. */
export const CAMP_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: '',
    items: [
      // Home has no `requires`: the camp part of it only appears with a camp, and the task part is for everyone.
      { href: ROUTES.camp, label: 'Home', icon: 'dashboard', exact: true },
    ],
  },
  {
    label: 'Operations',
    items: [
      // The Sessions entry is the list of sessions (a date range each, holding classes). Its address stays /camp/sessions.
      { href: ROUTES.sessions, label: 'Sessions', icon: 'calendar', requires: 'events:read' },
      { href: ROUTES.myClasses, label: 'My classes', icon: 'calendar-days', teachingOnly: true },
      { href: ROUTES.students, label: 'Students', icon: 'users', checkInAccess: true },
      {
        href: ROUTES.registration,
        label: 'Registration',
        icon: 'list',
        requires: 'registration:read',
        under: ROUTES.sessions,
      },
      // Attendance is the parent: the log is its page, and Check-in and On site sit beneath it.
      {
        href: ROUTES.attendance,
        label: 'Attendance',
        icon: 'clipboard-check',
        requires: 'attendance:read',
        hiddenWhenTeaching: true,
      },
      {
        href: ROUTES.checkIn,
        label: 'Check-in',
        icon: 'check',
        requires: 'attendance:record',
        under: ROUTES.attendance,
        teacherCheckIn: true,
      },
      { href: ROUTES.onSite, label: 'On site', icon: 'map-pin', requires: 'attendance:read', under: ROUTES.attendance },
    ],
  },
  {
    label: 'Work',
    hiddenWhenTeaching: true,
    projectAccess: true,
    items: [
      { href: ROUTES.tasks, label: 'My tasks', icon: 'tasks', projectAccess: true },
      { href: ROUTES.projects, label: 'Projects', icon: 'folder', projectAccess: true },
      { href: ROUTES.boards, label: 'Boards', icon: 'kanban', under: ROUTES.projects, projectAccess: true },
      { href: ROUTES.calendar, label: 'Calendar', icon: 'calendar-clock', under: ROUTES.projects, projectAccess: true },
    ],
  },
  {
    label: 'Admin',
    hiddenWhenTeaching: true,
    items: [
      { href: ROUTES.people, label: 'People', icon: 'users', requires: 'people:read', hiddenWhenTeaching: true },
      { href: ROUTES.members, label: 'Team access', icon: 'user', requires: 'members:read' },
      { href: ROUTES.reports, label: 'Reports', icon: 'chart', requires: 'audit:read' },
    ],
  },
];

/** Every item in the sidebar, in order. */
export const CAMP_NAV: readonly NavItem[] = CAMP_NAV_GROUPS.flatMap(group => group.items);

/** The items a person may see. `null` means they have no camp yet, so only items that need no permission remain. */
export const navFor = (viewer: NavViewer | null, items: readonly NavItem[] = CAMP_NAV): readonly NavItem[] => {
  const visible = items.filter(item => {
    if (viewer === null) {
      return !item.requires && !item.teachingOnly && item.checkInAccess !== true;
    }
    const teaching = viewer.teaching === true;

    // The instructor view shows its own items, plus the project items when the teacher has project access, and the Students and
    // Check-in items when it has check-in. Everyone else sees every item that is not teaching-only or check-in-only.
    const teachingItemInView =
      item.checkInAccess === true || item.teacherCheckIn === true
        ? viewer.checkInAccess === true
        : item.teachingOnly === true || (item.projectAccess === true && viewer.projectAccess === true);
    const inView = teaching ? teachingItemInView : !item.teachingOnly && item.checkInAccess !== true;
    // In the instructor view the check-in option grants attendance:record, which the role table does not carry.
    const granted =
      teaching && item.teacherCheckIn === true
        ? true
        : !item.requires || roleAllows(viewer.role, item.requires, teaching);

    return inView && granted;
  });

  // A child whose parent is not in view (Attendance, in the instructor view) is shown flat, not indented under nothing.
  const visibleHrefs = new Set(visible.map(item => item.href));

  return visible.map(item => (item.under && !visibleHrefs.has(item.under) ? { ...item, under: undefined } : item));
};

/** The groups a person may see, with the items they may see. A group with nothing visible is dropped. */
export const navGroupsFor = (
  viewer: NavViewer | null,
  groups: readonly NavGroup[] = CAMP_NAV_GROUPS,
): readonly NavGroup[] =>
  groups
    .filter(
      group =>
        !(
          viewer?.teaching === true &&
          group.hiddenWhenTeaching === true &&
          !(group.projectAccess === true && viewer.projectAccess === true)
        ),
    )
    .map(group => ({ label: group.label, items: navFor(viewer, group.items) }))
    .filter(group => group.items.length > 0);

export const isActive = (pathname: string, item: Pick<NavItem, 'href' | 'exact'>): boolean =>
  pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));

/**
 * The sidebar for a guardian: their children and what the camp shares about them, read only. It is the same shell as the camp, with
 * no staff screens. A guardian has a guardian link, not a camp membership, so nothing here needs a permission.
 */
export const PARENT_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: '',
    items: [{ href: ROUTES.parent, label: 'My children', icon: 'users', exact: true }],
  },
  {
    label: 'Family',
    items: [
      { href: ROUTES.parentSchedule, label: 'Schedule', icon: 'calendar-days' },
      { href: ROUTES.parentAttendance, label: 'Attendance', icon: 'clipboard-check' },
    ],
  },
];
