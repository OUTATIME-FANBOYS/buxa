import {
  authorize,
  canSeeChildDetails,
  holdsAction,
  homeKindFor,
  toLocalDate,
  type Actor,
  type HomeKind,
  type LocalDate,
} from '@buxa/domain';
import type { Board, Class, RosterRow, Session, Task } from '@buxa/contracts';
import type { ChildCheckIn, ChildSession } from '../../guardian/guardianPortal';
import { guardedCamps, guardedChildren, childCheckIns, childSchedule } from '../../guardian/guardianPortal';
import { getRuntime } from '../../shared/runtime';
import type { Session as SignedInSession } from '../../shared/auth/session';
import type {
  AdminClass,
  AdminTasks,
  AttentionItem,
  CamperAlert,
  ClassRoster,
  HomeClass,
  HomeCamp,
  HomeData,
  HomeTask,
  NeedsAttention,
  ParentChild,
  ParentClass,
  ParentHome,
  ParentWeekDay,
  SessionHealth,
  StaffOnSite,
  TaskSummary,
  TeacherHome,
  TodayAtCamp,
} from '@buxa/shared/home/homeData';
import { boardPath, groupsPath, placementPath, sessionPath } from '@buxa/shared/config/routes';
import { campHomeFor } from '../camp/campHome';
import { loadSessionGroups, type SessionGroupsData } from '../groups/loadGroupsPage';
import { landingContext } from './landingPath';
import { ageOn, campDayOf, classesOnCampDays, nextClassAfter } from './campSchedule';
import { summarizeTasks, visibleTasksFor } from './visibleTasks';
import type { Loaded } from '../common/loaded';

/** Rows on the admin tasks card. */
const ADMIN_TASK_ROWS = 5;
/** Rows on the teacher's "My tasks" card. */
const TEACHER_TASK_ROWS = 3;
/** Items on the Needs attention card before "See all". */
const ATTENTION_ROWS = 5;
/** Upcoming classes the admin home lists. */
const UPCOMING_ROWS = 5;
/** Days on the "this week" lists. */
const WEEK_DAYS = 7;
/** Staff roles, as the groups page counts them (libs/domain/src/groups/refusals.ts STAFF_ROLES). */
const STAFF_ROLES: readonly string[] = ['instructor', 'organizer', 'admin_staff'];

/**
 * The data for the signed-in person's home screen. The kind is chosen by homeKindFor (which reads landingFor): the same rule that
 * decides where the person lands. Each kind is assembled from the existing camp queries and the same permission checks as the page
 * the data links to. A fact the viewer may not read is null, and nothing outside the kind's shape is returned.
 *
 * Returns null when the person has no camp to show a camp home for (the camp setup flow answers that case).
 */
export async function getHomeData(session: SignedInSession): Promise<HomeData | null> {
  const context = await landingContext(session);
  const kind: HomeKind = homeKindFor(context.facts, context.access);
  const firstName = session.user.firstName;

  if (kind === 'parent') {
    return parentHomeFor(session.user.id, firstName);
  }
  if (context.actor === null) {
    return null;
  }

  const actor = context.actor;
  const camp = await homeCamp(actor);
  switch (kind) {
    case 'admin':
      return adminHome(actor, firstName, camp);
    case 'teacher':
      return teacherHome(actor, firstName, camp);
    case 'camp':
      return campHome(actor, firstName, camp);
  }
}

/** The camp's id, name, zone and today's camp-local day. The zone is read once here; every time on the screen uses it. */
async function homeCamp(actor: Actor): Promise<HomeCamp> {
  const org = await getRuntime().services.orgs.getCamp(actor);

  return {
    campId: org.id,
    name: org.name,
    timeZone: org.timezone,
    today: toLocalDate(new Date(), org.timezone),
  };
}

async function adminHome(actor: Actor, firstName: string, camp: HomeCamp): Promise<HomeData> {
  const facts = await campHomeFor(actor, firstName);
  const sessions = await liveSessions(actor, camp.today);
  const classes = sessions === null ? null : await classesBySession(actor, sessions);
  const groups = sessions === null ? new Map<string, SessionGroupsData>() : await groupsBySession(actor, sessions);
  const tasks = await visibleTasksOf(actor, camp.today);
  const now = Date.now();
  const allClasses = classes === null ? [] : [...classes.values()].flat();

  return {
    kind: 'admin',
    firstName,
    camp,
    attention: attentionFor(sessions, classes, groups, tasks, camp.today),
    today: todayAtCamp(facts.onSite, facts.checkedInToday),
    classesRunning:
      classes === null
        ? null
        : allClasses.filter(c => activeOccurrence(c) && Date.parse(c.startsAt) <= now && now < Date.parse(c.endsAt))
            .length,
    staffOnSite: await staffOnSiteFor(actor),
    sessionHealth: sessionHealthFor(sessions, classes, groups),
    upcomingClasses:
      classes === null
        ? null
        : allClasses
            .filter(c => activeOccurrence(c) && Date.parse(c.startsAt) >= now)
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
            .slice(0, UPCOMING_ROWS)
            .map(c => adminClass(c, camp.timeZone)),
    checkInsByDay: facts.checkInsByDay,
    tasks: adminTasks(tasks),
  };
}

async function campHome(actor: Actor, firstName: string, camp: HomeCamp): Promise<HomeData> {
  const facts = await campHomeFor(actor, firstName);

  return {
    kind: 'camp',
    firstName,
    camp,
    today: todayAtCamp(facts.onSite, facts.checkedInToday),
    upcomingClasses:
      facts.upcomingSessions?.map(s => ({
        id: s.id,
        className: s.className,
        startsAt: s.startsAt,
        location: s.location,
      })) ?? null,
  };
}

async function teacherHome(actor: Actor, firstName: string, camp: HomeCamp): Promise<TeacherHome> {
  const classes = await assignedClasses(actor);
  const today = camp.today;
  const { timeZone } = camp;
  const todayClasses = classes === null ? null : classesOnCampDays(classes, today, 1, timeZone);
  const firstToday = todayClasses?.[0] ?? null;

  return {
    kind: 'teacher',
    firstName,
    camp,
    todayClasses,
    nextClass: classes === null ? null : nextClassAfter(classes, today, timeZone),
    thisWeek: classes === null ? null : classesOnCampDays(classes, today, WEEK_DAYS, timeZone),
    todayRoster: firstToday === null ? null : await rosterFor(actor, firstToday.id),
    alerts: canSeeChildDetails(actor) ? alertsFor() : null,
    canCheckIn: authorize(actor, 'attendance:record').allow,
    tasks: await tasksFor(actor, today, TEACHER_TASK_ROWS, actor.userId),
  };
}

/** The roster numbers for one class (count and age range). Null when the viewer may not read the roster for it. */
async function rosterFor(actor: Actor, classId: string): Promise<ClassRoster | null> {
  let rows: RosterRow[];
  try {
    rows = await getRuntime().services.classes.listMyRoster(actor, classId);
  } catch {
    // The class service refuses a class the teacher does not teach; the card then has nothing to show.
    return null;
  }
  const ages = rows.map(row => row.age).filter((age): age is number => age !== null);

  return {
    classId,
    campers: rows.length,
    ageMin: ages.length === 0 ? null : Math.min(...ages),
    ageMax: ages.length === 0 ? null : Math.max(...ages),
  };
}

/**
 * Campers on a class with an alert. Called only with people:read_child_details (see getHomeData). No medical or allergy record is
 * stored yet (guardianPortal: "Medical details are not stored here yet"), so this has no source and returns none until one exists.
 */
function alertsFor(): CamperAlert[] {
  return [];
}

/** The classes this person may read (the service applies the instructor view's assigned-classes scope). Null when they may not read classes. */
async function assignedClasses(actor: Actor): Promise<HomeClass[] | null> {
  // holdsAction, not authorize: the class service applies the assigned-classes scope per class, so a per-request check here would refuse all.
  if (!holdsAction(actor, 'events:read')) {
    return null;
  }
  const { classes } = getRuntime().services;
  const sessions = await classes.listSessions(actor);
  if (!sessions.ok) {
    return null;
  }
  const perSession = await Promise.all(
    sessions.value.map(async session => {
      const found = await classes.listClasses(actor, session.id);

      return found.ok ? found.value : [];
    }),
  );

  return perSession.flat().map(c => ({ id: c.id, className: c.name, startsAt: c.startsAt, location: c.location }));
}

/**
 * The family home for one guardian. Only the children this login guards (guardedChildren, row-level security in the database), each
 * child's own schedule and check-ins, and the week in camp time. No task data is read here.
 */
export async function parentHomeFor(userId: string, firstName: string, now: Date = new Date()): Promise<ParentHome> {
  const { pool } = getRuntime();
  const children: ParentChild[] = [];
  const classes: ParentClass[] = [];
  for (const camp of await guardedCamps(pool, userId)) {
    const today: LocalDate = toLocalDate(now, camp.timezone);
    for (const child of await guardedChildren(pool, userId, camp.orgId)) {
      const [schedule, checkIns]: [ChildSession[], ChildCheckIn[]] = await Promise.all([
        childSchedule(pool, userId, camp.orgId, child.id),
        childCheckIns(pool, userId, camp.orgId, child.id),
      ]);
      const mine: ParentClass[] = schedule.map((s, i) => ({
        id: `${child.id}:${s.startsAt}:${i}`,
        childId: child.id,
        childName: child.givenName,
        className: s.className,
        sessionName: s.sessionName,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        location: s.location,
        timeZone: camp.timezone,
      }));
      const checkedIn = checkIns
        .filter(c => campDayOf(c.checkedInAt, camp.timezone) === today)
        .sort((a, b) => Date.parse(b.checkedInAt) - Date.parse(a.checkedInAt))[0];
      children.push({
        id: child.id,
        givenName: child.givenName,
        familyName: child.familyName,
        age: ageOn(child.dateOfBirth, today),
        campId: camp.orgId,
        campName: camp.name,
        timeZone: camp.timezone,
        checkedInAt: checkedIn?.checkedInAt ?? null,
        nextClass: mine.find(c => Date.parse(c.startsAt) >= now.getTime()) ?? null,
      });
      classes.push(...classesOnCampDays(mine, today, WEEK_DAYS, camp.timezone));
    }
  }

  return { kind: 'parent', firstName, children, week: groupByCampDay(classes) };
}

/** Classes grouped by their camp-local day, earliest day first. Each class keeps its own camp zone for its day label. */
function groupByCampDay(classes: readonly ParentClass[]): ParentWeekDay[] {
  const byDay = new Map<string, ParentClass[]>();
  for (const c of [...classes].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const day = campDayOf(c.startsAt, c.timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), c]);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, dayClasses]) => ({ day, classes: dayClasses }));
}

/** The visible open tasks of the actor, with the status of each (by its column's kind), or null when they may not read tasks. */
interface VisibleTasks {
  visible: HomeTask[];
  /** Each visible task's column kind, by task id. */
  kindByTask: Map<string, Board['columns'][number]['kind'] | undefined>;
}

/** Visible open tasks for the actor. Boards come from the Boards page's own list (membership applied). */
async function visibleTasksOf(actor: Actor, today: LocalDate): Promise<VisibleTasks | null> {
  if (!authorize(actor, 'tasks:read').allow) {
    return null;
  }
  const { kanban } = getRuntime().services;
  const boards: Board[] = await kanban.listBoards(actor);
  const tasks: Task[] = (await Promise.all(boards.map(board => kanban.listTasks(actor, board.id)))).flat();
  const columnKind = new Map(boards.flatMap(board => board.columns.map(column => [column.id, column.kind] as const)));

  return {
    visible: visibleTasksFor(actor, boards, tasks, today),
    kindByTask: new Map(tasks.map(task => [task.id, columnKind.get(task.columnId)])),
  };
}

/** Visible open tasks for the actor, or null when they may not read tasks. */
async function tasksFor(
  actor: Actor,
  today: LocalDate,
  limit: number,
  assigneeId?: string,
): Promise<TaskSummary | null> {
  const found = await visibleTasksOf(actor, today);
  if (found === null) {
    return null;
  }

  return summarizeTasks(
    found.visible.filter(task => assigneeId === undefined || task.assigneeId === assigneeId),
    limit,
  );
}

function adminTasks(found: VisibleTasks | null): AdminTasks | null {
  if (found === null) {
    return null;
  }
  const summary = summarizeTasks(found.visible, ADMIN_TASK_ROWS);
  const kind = (task: HomeTask) => found.kindByTask.get(task.id);

  return {
    ...summary,
    toDo: found.visible.filter(task => kind(task) === 'open').length,
    inProgress: found.visible.filter(task => kind(task) === 'active').length,
  };
}

function todayAtCamp(onSite: number | null, checkedInToday: number | null): TodayAtCamp | null {
  return onSite === null && checkedInToday === null ? null : { onSite, checkedInToday };
}

/** A class occurrence that takes places (a cancelled day does not). */
function activeOccurrence(c: Class): boolean {
  return c.occurrenceStatus === 'active';
}

/** Camp-local label for a class's day and time, formatted once here. */
function adminClass(c: Class, timeZone: string): AdminClass {
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(
    new Date(c.startsAt),
  );
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  const time = `${clock.format(new Date(c.startsAt))}–${clock.format(new Date(c.endsAt))}`;

  return { id: c.id, className: c.name, day, time, location: c.location };
}

/** Live sessions that have not ended, earliest first. Null when the viewer may not read sessions. */
async function liveSessions(actor: Actor, today: LocalDate): Promise<Session[] | null> {
  const listed = await getRuntime().services.classes.listSessions(actor);
  if (!listed.ok) {
    return null;
  }

  return listed.value
    .filter(s => s.status === 'live' && s.archivedAt === null && (s.endsOn === null || s.endsOn >= today))
    .sort((a, b) => (a.startsOn ?? '').localeCompare(b.startsOn ?? '') || a.name.localeCompare(b.name));
}

/** Each live session's classes (every day), by session id. A session whose classes cannot be read has none. */
async function classesBySession(actor: Actor, sessions: readonly Session[]): Promise<Map<string, Class[]>> {
  const { classes } = getRuntime().services;
  const entries = await Promise.all(
    sessions.map(async session => {
      const found = await classes.listClasses(actor, session.id);

      return [session.id, found.ok ? found.value : []] as const;
    }),
  );

  return new Map(entries);
}

/** Each live session's groups, placements and campers, from the placement page's own loader. A session the viewer may not read is absent. */
async function groupsBySession(actor: Actor, sessions: readonly Session[]): Promise<Map<string, SessionGroupsData>> {
  const loaded: [string, Loaded<SessionGroupsData>][] = await Promise.all(
    sessions.map(
      async session => [session.id, await loadSessionGroups(actor, session.id, { fittingGroups: true })] as const,
    ),
  );
  const byId = new Map<string, SessionGroupsData>();
  for (const [id, outcome] of loaded) {
    if (outcome.ok) {
      byId.set(id, outcome.value);
    }
  }

  return byId;
}

/**
 * Series counted once: places and enrolments are per series, so each series contributes one of its active days. Returns the places,
 * the seats taken and the waitlist per session.
 */
function seriesTotals(classes: readonly Class[]): { places: number; filled: number; waitlisted: number } {
  const series = uniqueSeries(classes);

  return {
    places: series.reduce((sum, c) => sum + c.capacity, 0),
    filled: series.reduce((sum, c) => sum + c.seatsTaken, 0),
    waitlisted: series.reduce((sum, c) => sum + c.waitlisted, 0),
  };
}

/**
 * The Needs attention items, in card order: staffing, placement, waitlist, then tasks (overdue first). Null when the viewer can read
 * none of the sources; an empty `total` means the card is removed.
 */
function attentionFor(
  sessions: readonly Session[] | null,
  classes: Map<string, Class[]> | null,
  groups: Map<string, SessionGroupsData>,
  tasks: VisibleTasks | null,
  today: LocalDate,
): NeedsAttention | null {
  if (sessions === null && tasks === null) {
    return null;
  }
  const items: AttentionItem[] = [];

  for (const session of sessions ?? []) {
    const placed = groups.get(session.id);
    if (placed) {
      items.push(...staffingItems(session, placed));
      items.push(...placementItems(session, placed));
    }
    for (const c of uniqueSeries(classes?.get(session.id) ?? [])) {
      const free = Math.max(0, c.capacity - c.seatsTaken);
      const enrolNow = Math.min(c.waitlisted, free);
      if (enrolNow > 0) {
        items.push({
          id: `waitlist:${c.seriesId}`,
          kind: 'waitlist',
          title: `${enrolNow} waitlisted ${enrolNow === 1 ? 'camper' : 'campers'} can now enrol`,
          subtitle: `${c.name} · ${session.name}`,
          action: 'Review',
          href: sessionPath(session.id),
        });
      }
    }
  }

  if (tasks !== null) {
    const late = summarizeTasks(
      tasks.visible.filter(task => task.overdue || task.dueSoon),
      Number.POSITIVE_INFINITY,
    ).rows;
    for (const task of late) {
      items.push(taskItem(task, today));
    }
  }

  return { total: items.length, items: items.slice(0, ATTENTION_ROWS) };
}

/** One row per series, so a class that repeats each day is listed once. */
function uniqueSeries(classes: readonly Class[]): Class[] {
  const bySeries = new Map<string, Class>();
  for (const c of classes.filter(activeOccurrence)) {
    if (!bySeries.has(c.seriesId)) {
      bySeries.set(c.seriesId, c);
    }
  }

  return [...bySeries.values()];
}

/** A group needs staff for its full capacity: ceil(capacity / ratio) at full capacity, less the staff it has. */
function staffingItems(session: Session, placed: SessionGroupsData): AttentionItem[] {
  return placed.groups.flatMap(group => {
    if (group.ratioCampers === null || group.ratioCampers <= 0) {
      return [];
    }
    const required = Math.ceil(group.capacity / group.ratioCampers);
    const missing = required - group.staff;
    if (missing <= 0) {
      return [];
    }

    return [
      {
        id: `staffing:${group.id}`,
        kind: 'staffing' as const,
        title: `${group.name} needs ${missing} more ${missing === 1 ? 'staff member' : 'staff'} at full capacity`,
        subtitle: `${session.name} · ${group.staff} assigned`,
        action: 'Add staff',
        href: groupsPath(session.id),
      },
    ];
  });
}

/** Campers not placed in a group of this session. Only a session with groups can place anyone, so it has no row without them. */
function placementItems(session: Session, placed: SessionGroupsData): AttentionItem[] {
  if (placed.groups.length === 0) {
    return [];
  }
  const unplaced = unplacedCampers(placed);
  if (unplaced.length === 0) {
    return [];
  }
  const needOverride = unplaced.filter(camper => camper.fittingGroupIds.length === 0).length;
  const count = unplaced.length;

  return [
    {
      id: `placement:${session.id}`,
      kind: 'placement',
      title: `${count} ${count === 1 ? 'camper is' : 'campers are'} not placed in a group`,
      subtitle: needOverride > 0 ? `${session.name} · ${needOverride} need an age override` : session.name,
      action: 'Open Placement',
      href: placementPath(session.id),
    },
  ];
}

function taskItem(task: HomeTask, today: LocalDate): AttentionItem {
  if (task.restricted) {
    return {
      id: `task:${task.id}`,
      kind: 'task',
      title: 'Task hidden',
      subtitle: 'Mentions a child. Needs child details access.',
      action: 'Open task',
      href: boardPath(task.boardId),
    };
  }
  const days = task.due === null ? 0 : task.overdue ? daysBetween(task.due, today) : daysBetween(today, task.due);
  const when = task.overdue
    ? `Overdue ${days} ${days === 1 ? 'day' : 'days'}`
    : `Due in ${days} ${days === 1 ? 'day' : 'days'}`;

  return {
    id: `task:${task.id}`,
    kind: 'task',
    title: task.title ?? '',
    subtitle: `${task.boardName} · ${when}`,
    action: 'Open task',
    href: boardPath(task.boardId),
  };
}

/** Whole camp days from `from` to `to` (a calendar step, no zone). Negative when `to` is earlier. */
function daysBetween(from: LocalDate, to: LocalDate): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);

  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** The health of each live session, in start order. Empty when there are none or their classes cannot be read. Each figure comes from the same series as its session's classes page. */
function sessionHealthFor(
  sessions: readonly Session[] | null,
  classes: Map<string, Class[]> | null,
  groups: Map<string, SessionGroupsData>,
): SessionHealth[] {
  if (!sessions || !classes) {
    return [];
  }

  return sessions.map(session => {
    const totals = seriesTotals(classes.get(session.id) ?? []);
    const placed = groups.get(session.id);

    return {
      sessionId: session.id,
      name: session.name,
      href: sessionPath(session.id),
      places: totals.places,
      filled: totals.filled,
      waitlisted: totals.waitlisted,
      unplaced: placed ? unplacedCampers(placed).length : null,
    };
  });
}

/** The campers with no camper place in this session's groups (the same pool the placement page lists). */
function unplacedCampers(placed: SessionGroupsData): SessionGroupsData['campers'] {
  const placedIds = new Set(placed.assignments.filter(a => a.role === 'camper').map(a => a.personId));

  return placed.campers.filter(camper => !placedIds.has(camper.id));
}

/** Staff on site and the staff the camp has. Null unless the viewer may read attendance and people. */
async function staffOnSiteFor(actor: Actor): Promise<StaffOnSite | null> {
  if (!authorize(actor, 'attendance:read').allow || !authorize(actor, 'people:read').allow) {
    return null;
  }
  const { attendance, people } = getRuntime().services;
  const [entries, list] = await Promise.all([attendance.onSite(actor), people.list(actor)]);
  const isStaff = (roles: readonly string[]) => roles.some(role => STAFF_ROLES.includes(role));

  return {
    onSite: entries.filter(entry => isStaff(entry.person.roles)).length,
    total: list.filter(person => !person.archived && isStaff(person.roles)).length,
  };
}
