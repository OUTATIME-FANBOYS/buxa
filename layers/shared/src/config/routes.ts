import type { PeopleTab } from '../camp/peopleTabs';
import type { SessionTab } from '../camp/sessionTabs';

/**
 * Every URL in the web app, defined once. Links, redirects, navigation and tests all read from here,
 * so renaming a page means changing one line.
 */
export const ROUTES = {
  home: '/',
  signIn: '/sign-in',
  // Account recovery and the second factor. All sit outside the camp area (docs/auth.md).
  forgotPassword: '/forgot-password',
  // Where the link in a password or confirmation email lands.
  authConfirm: '/auth/confirm',
  newPassword: '/new-password',
  twoStep: '/two-step',
  changePassword: '/account/password',
  // The signed-in person's own profile (name, clock format, email, appearance). Needs a session only, not a camp.
  account: '/account',
  camp: '/camp',
  // Camp operations: need a signed-in session and a camp.
  members: '/camp/members',
  // Manage access: change each member's role. Needs members:change_role (admins and the owner).
  newCamp: '/camp/new',
  people: '/camp/people',
  // Opens the Add person pop-up on the People page (the page itself has no add address).
  addPerson: '/camp/people?add=person',
  // One household: its members and every edit to it. Needs people:read to see it; the edits need the same rights as on a person.
  households: '/camp/households',
  checkIn: '/camp/check-in',
  onSite: '/camp/on-site',
  attendance: '/camp/attendance',
  // Sessions: date ranges that hold classes, and their enrolments. Reading needs events:read; creating, enrolling and importing need classes:manage.
  // The old /camp/classes addresses redirect here (apps/web/next.config.ts).
  sessions: '/camp/sessions',
  // A teacher's own classes, grouped by session. Read only; teachers only (anyone else gets not found).
  myClasses: '/camp/my-classes',
  // The register for one class day (see classRegisterPath).
  classRegister: '/camp/class-register',
  // A teacher's students: the campers enrolled in its classes, with whether each is on site. Needs the check-in option; teachers only.
  students: '/camp/students',
  // The instructor portal (behind BUXA_INSTRUCTOR_PORTAL, off by default; see config/features.ts): a teacher's sessions and each
  // class's roster, as names and ages. Teachers only; anyone else, or the flag off, gets not found.
  portal: '/camp/portal',
  newSession: '/camp/sessions/new',
  sessionImport: '/camp/sessions/import',
  sessionImportTemplate: '/camp/sessions/import/template',
  sessionImportErrorReport: '/camp/sessions/import/error-report',
  // Registration: forms that cover sessions. Reading submissions needs registration:read; building a form needs
  // registration:manage; taking a registration needs registration:submit.
  registration: '/camp/registration',
  // The camp's waiver: publishing versions and seeing who signed. Needs waivers:manage.
  waivers: '/camp/waivers',
  // Work: tasks kept in this browser (the kanban demo), shown in the same shell.
  tasks: '/camp/tasks',
  projects: '/camp/projects',
  boards: '/camp/boards',
  calendar: '/camp/calendar',
  // Stats (the old Reports page). The CSV export stays at /camp/reports/export, an API route, not navigation.
  stats: '/camp/stats',
  reports: '/camp/reports',
  settings: '/camp/settings',
  // Help: how to export and import, in plain words. Anyone signed in to a camp may read it.
  help: '/camp/help',
  // The guardian's area: their children, the schedule and attendance across them, all read only. Needs a session and a guardian
  // link, not a camp membership. The link page is also under /parent, so the invite address keeps working.
  agents: '/camp/agents',
  assistant: '/camp/assistant',
  assistantActivity: '/camp/settings/activity',
  // The full-page chat. `assistant` above is its settings and activity page.
  askBuxa: '/assistant',
  parent: '/parent',
  parentSchedule: '/parent/schedule',
  parentAttendance: '/parent/attendance',
  parentContact: '/parent/contact',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];

/** A person's page. Ids are validated by the page, not here. */
export const personPath = (id: string): string => `${ROUTES.people}/${encodeURIComponent(id)}`;

/** One class's roster in the instructor portal: names and ages. */
export const portalRosterPath = (classId: string): string => `${ROUTES.portal}/classes/${encodeURIComponent(classId)}`;

/** The attendance register for one class day. */
export const classRegisterPath = (meetingId: string): string =>
  `${ROUTES.classRegister}/${encodeURIComponent(meetingId)}`;

/** One session: its classes and their enrolments. */
export const sessionPath = (sessionId: string): string => `${ROUTES.sessions}/${encodeURIComponent(sessionId)}`;

/** One tab of a session's page. The URL keeps it in `?tab=`, so refresh and back return to it. Classes is the default tab. */
export const sessionTabPath = (sessionId: string, tab: SessionTab): string => `${sessionPath(sessionId)}?tab=${tab}`;

/** One registration form: its questions, publishing and submissions by session. */
export const registrationFormPath = (formId: string): string => `${ROUTES.registration}/${encodeURIComponent(formId)}`;

/**
 * A file a form offers families (a blank immunization form, say). The session is the one the family registers for: the download
 * route checks the form covers it, so a link is only as good as its session.
 */
export const registrationFormFilePath = (fileId: string, sessionId: string): string =>
  `${ROUTES.registration}/files/${encodeURIComponent(fileId)}?session=${encodeURIComponent(sessionId)}`;

/** A document a family sent with a registration, for staff to open and check. */
export const registrationDocumentPath = (fileId: string): string =>
  `${ROUTES.registration}/documents/${encodeURIComponent(fileId)}`;

/** The page where staff take a registration for a family, on a published form. */

/** A session's groups and rooms page (phase 4). Needs classes:manage to change them; everyone reads them. */
export const remindersPath = (sessionId: string): string => `${sessionPath(sessionId)}/reminders`;
export const groupsPath = (sessionId: string): string => `${sessionPath(sessionId)}/groups`;

/** A session's placement board: the groups with their members, the campers not placed yet, and the place and auto-place actions. Needs classes:manage to change. */
export const placementPath = (sessionId: string): string => `${sessionPath(sessionId)}/placement`;

/** The old assign page. It now redirects to the placement board; kept only so old links land on the right screen. */
export const assignPath = (sessionId: string): string => `${sessionPath(sessionId)}/assign`;

/** A session's roster as a printable page (phase 4). Needs the same read as the Groups and Assign screens. */
/** The printable roster. `query` is a scope query from `rosterScopeQuery` (`?group=…` or `?room=…`), empty for the whole session. */
export const rosterPrintPath = (sessionId: string, query = ''): string => `${sessionPath(sessionId)}/roster${query}`;

/** A session's roster as a CSV download (phase 4). Needs the same read as the Groups and Assign screens. */
export const rosterCsvPath = (sessionId: string, query = ''): string => `${sessionPath(sessionId)}/roster.csv${query}`;

/** The page that adds a class to a session. */

/** The page that changes a person's details. Needs people:update. */

/** The People page on one of its tabs (`people` or `households`). The URL keeps the tab in `?tab=`, so refresh and back return to it. */
export const peopleTabPath = (tab: PeopleTab): string => `${ROUTES.people}?tab=${tab}`;

/** One household's page: its members and every edit to the household. */
export const householdPath = (id: string): string => `${ROUTES.households}/${encodeURIComponent(id)}`;

/** The board (board, list, calendar and timeline views) of one project. */
export const boardPath = (projectId: string): string => `${ROUTES.boards}/${encodeURIComponent(projectId)}`;

/** True for the camp area and everything under it (so `/camping` does not match). */
export const isCampPath = (pathname: string): boolean =>
  pathname === ROUTES.camp || pathname.startsWith(`${ROUTES.camp}/`);
