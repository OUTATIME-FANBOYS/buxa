import { holdsAction, isVolunteerView, type Action, type Actor } from '@buxa/domain';
import { agentScreensOn } from '../config/features';
import { ROUTES, type RoutePath } from '../config/routes';

/**
 * Which sidebar a person is shown. `camp` is the staff and admin sidebar. `instructor` is the instructor view, a viewer whose person
 * is an instructor. A person has one portal; their permissions decide what is in it.
 */
export type Portal = 'camp' | 'instructor';

export interface NavItem {
  href: RoutePath;
  label: string;
  icon: string;
  /** Highlight for this address only, not for pages beneath it. */
  exact?: boolean;
  /**
   * Shown only to a viewer who holds this action (see `holdsAction`). Absent: shown to everyone in the portal, including someone
   * with no camp yet.
   */
  requires?: Action;
  /**
   * In the instructor sidebar only, shown only to an instructor who holds this action; it replaces `requires` there. Used by the Work
   * items: the camp sidebar shows them to everyone, and the instructor sidebar only with the projects.read option.
   */
  instructorRequires?: Action;
  /** For a volunteer (see `isVolunteerView`), the action that replaces `requires`. */
  volunteerRequires?: Action;
  /**
   * In the instructor sidebar only, shown only while BUXA_INSTRUCTOR_PORTAL is on (`NavViewer.instructorPortal`). Used by the teacher
   * home, which is part of the portal.
   */
  instructorPortalOnly?: true;
  /** The sidebars that show this item. Absent: the camp sidebar only. */
  portals?: readonly Portal[];
  /** Shown only while the assistant is switched on for this person. */
  assistant?: true;
  /** Shown only while BUXA_AGENT_SCREENS is on. */
  agentScreens?: true;
  /** The item is a child of the item at this address: the sidebar shows it indented, just below its parent. */
  under?: RoutePath;
}

export interface NavGroup {
  /** The heading above the group. Empty for the group that holds Home. */
  label: string;
  items: readonly NavItem[];
}

/**
 * The sidebar a person sees: their portal, and the navigation actions they hold. Plain data, so the server can pass it to a client
 * component. Built by `navViewerOf`. `null` means no camp yet.
 */
export interface NavViewer {
  portal: Portal;
  /** BUXA_INSTRUCTOR_PORTAL is on. Only the instructor sidebar's teacher home depends on it. */
  instructorPortal: boolean;
  actions: readonly Action[];
  /** The assistant is switched on for this person. */
  assistant?: boolean;
  /** BUXA_AGENT_SCREENS is on. */
  agentScreens?: boolean;
  /** The person is in the volunteer view. */
  volunteer?: boolean;
}

const DEFAULT_PORTALS: readonly Portal[] = ['camp'];

/** The Work items: the camp sidebar shows them to everyone; the instructor sidebar shows them with the projects.read option. */
const WORK = {
  instructorRequires: 'tasks:read',
  volunteerRequires: 'tasks:read',
  portals: ['camp', 'instructor'],
} as const satisfies Partial<NavItem>;

/** The one sidebar, defined once. Groups appear in this order, and so do their items. */
export const CAMP_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: '',
    items: [
      // Home has no gate: it is shown to everyone in the camp sidebar, with a camp or without one.
      { href: ROUTES.camp, label: 'Home', icon: 'dashboard', exact: true, portals: ['camp'] },
      // The instructor sidebar's Home is the teacher home (the portal), and only while the portal flag is on.
      {
        href: ROUTES.portal,
        label: 'Home',
        icon: 'dashboard',
        exact: true,
        portals: ['instructor'],
        instructorPortalOnly: true,
      },
      // Its own row, directly after Home, in either sidebar.
      { href: ROUTES.askBuxa, label: 'Ask Buxa', icon: 'ask-buxa', portals: ['camp', 'instructor'], assistant: true },
    ],
  },
  {
    label: 'Operations',
    items: [
      // The Sessions entry is the list of sessions (a date range each, holding classes). Its address stays /camp/sessions.
      { href: ROUTES.sessions, label: 'Sessions', icon: 'calendar', requires: 'events:read' },
      { href: ROUTES.myClasses, label: 'My classes', icon: 'calendar-days', portals: ['instructor'] },
      {
        href: ROUTES.students,
        label: 'Students',
        icon: 'users',
        requires: 'attendance:record',
        portals: ['instructor'],
      },
      {
        href: ROUTES.registration,
        label: 'Registration',
        icon: 'list',
        requires: 'registration:read',
        under: ROUTES.sessions,
      },
      { href: ROUTES.waivers, label: 'Waivers', icon: 'file', requires: 'waivers:manage', under: ROUTES.sessions },
      // Attendance is the parent: the log is its page, and Check-in and On site sit beneath it.
      { href: ROUTES.attendance, label: 'Attendance', icon: 'clipboard-check', requires: 'attendance:read' },
      // Check-in sits under Attendance for staff. An instructor who holds check-in sees it alone, flat, in the instructor sidebar.
      {
        href: ROUTES.checkIn,
        label: 'Check-in',
        icon: 'check',
        requires: 'attendance:record',
        under: ROUTES.attendance,
        portals: ['camp', 'instructor'],
      },
      {
        href: ROUTES.onSite,
        label: 'On site',
        icon: 'map-pin',
        requires: 'attendance:read',
        volunteerRequires: 'attendance:record',
        under: ROUTES.attendance,
      },
    ],
  },
  {
    label: 'Work',
    items: [
      { ...WORK, href: ROUTES.tasks, label: 'My tasks', icon: 'tasks' },
      { ...WORK, href: ROUTES.projects, label: 'Projects', icon: 'folder' },
      { ...WORK, href: ROUTES.boards, label: 'Boards', icon: 'kanban', under: ROUTES.projects },
      { ...WORK, href: ROUTES.calendar, label: 'Calendar', icon: 'calendar-clock', under: ROUTES.projects },
      { href: ROUTES.stats, label: 'Stats', icon: 'chart', requires: 'audit:read' },
    ],
  },
  {
    label: 'Admin',
    items: [
      { href: ROUTES.people, label: 'People', icon: 'users', requires: 'people:read' },
      { href: ROUTES.members, label: 'Team access', icon: 'user', requires: 'members:read' },
      { href: ROUTES.agents, label: 'Agents', icon: 'agent', requires: 'org:update', agentScreens: true },
    ],
  },
];

/** Every item in the sidebar, in order. */
export const CAMP_NAV: readonly NavItem[] = CAMP_NAV_GROUPS.flatMap(group => group.items);

/** Every action a sidebar item requires. The server sends a viewer only these, so the sidebar never sees more than it shows. */
export const NAV_REQUIRED_ACTIONS: readonly Action[] = [
  ...new Set(
    CAMP_NAV.flatMap(item =>
      [item.requires, item.instructorRequires, item.volunteerRequires].filter((a): a is Action => a !== undefined),
    ),
  ),
];

/**
 * The sidebar viewer for a person: their portal and the navigation actions they hold. `null` for someone with no camp yet.
 * `instructorPortal` is BUXA_INSTRUCTOR_PORTAL, read by the layout (it is an environment setting, so the caller passes it in).
 */
export const navViewerOf = (
  actor: Pick<Actor, 'role' | 'instructor' | 'options' | 'volunteer'> | null,
  instructorPortal = false,
  assistant = false,
  agentScreens = agentScreensOn(),
): NavViewer | null =>
  actor === null
    ? null
    : {
        portal: actor.role === 'viewer' && actor.instructor === true ? 'instructor' : 'camp',
        instructorPortal,
        actions: NAV_REQUIRED_ACTIONS.filter(action => holdsAction(actor, action)),
        ...(assistant ? { assistant: true } : {}),
        ...(agentScreens ? { agentScreens: true } : {}),
        ...(isVolunteerView(actor) ? { volunteer: true } : {}),
      };

/** The action an item needs in a given sidebar, or `undefined` when it needs none there. */
const gateOf = (item: NavItem, portal: Portal, volunteer: boolean): Action | undefined => {
  if (volunteer && item.volunteerRequires !== undefined) {
    return item.volunteerRequires;
  }

  return portal === 'instructor' && item.instructorRequires !== undefined ? item.instructorRequires : item.requires;
};

/** The items a person may see. `null` means no camp yet: the camp sidebar, with only the items that need no action. */
export const navFor = (viewer: NavViewer | null, items: readonly NavItem[] = CAMP_NAV): readonly NavItem[] => {
  const portal = viewer?.portal ?? 'camp';
  const visible = items.filter(item => {
    const gate = gateOf(item, portal, viewer?.volunteer === true);

    return (
      (item.portals ?? DEFAULT_PORTALS).includes(portal) &&
      (!item.instructorPortalOnly || viewer?.instructorPortal === true) &&
      (!item.assistant || viewer?.assistant === true) &&
      (!item.agentScreens || viewer?.agentScreens === true) &&
      (gate === undefined || viewer?.actions.includes(gate) === true)
    );
  });

  // A child whose parent is not in view (Attendance, in the instructor sidebar) is shown flat, not indented under nothing.
  const visibleHrefs = new Set(visible.map(item => item.href));

  return visible.map(item => (item.under && !visibleHrefs.has(item.under) ? { ...item, under: undefined } : item));
};

/** The groups a person may see, with the items they may see. A group with nothing visible is dropped. */
export const navGroupsFor = (
  viewer: NavViewer | null,
  groups: readonly NavGroup[] = CAMP_NAV_GROUPS,
): readonly NavGroup[] =>
  groups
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
      { href: ROUTES.parentContact, label: 'Contact details', icon: 'user' },
    ],
  },
];
