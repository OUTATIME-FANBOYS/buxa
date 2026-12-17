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
import type { Board, RosterRow, Task } from '@buxa/contracts';
import type { ChildSession } from '../../../guardian/guardianPortal';
import { guardedCamps, guardedChildren, childSchedule } from '../../../guardian/guardianPortal';
import { getRuntime } from '../../../shared/runtime';
import type { Session } from '../../../shared/auth/session';
import type {
  CamperAlert,
  ClassRoster,
  HomeClass,
  HomeCamp,
  HomeData,
  ParentChild,
  TaskSummary,
  TeacherHome,
  TodayAtCamp,
} from '@buxa/shared/home/homeData';
import { campHomeFor } from '../../admin/camp/campHome';
import { landingContext } from './landingPath';
import { classesOnCampDays, nextClassAfter } from './campSchedule';
import { summarizeTasks, visibleTasksFor } from './visibleTasks';

/** Rows on the admin tasks card. */
const ADMIN_TASK_ROWS = 5;
/** Rows on the teacher's "My tasks" card. */
const TEACHER_TASK_ROWS = 3;
/** Days on the "this week" lists. */
const WEEK_DAYS = 7;

/**
 * The data for the signed-in person's home screen. The kind is chosen by homeKindFor (which reads landingFor): the same rule that
 * decides where the person lands. Each kind is assembled from the existing camp queries and the same permission checks as the page
 * the data links to. A fact the viewer may not read is null, and nothing outside the kind's shape is returned.
 *
 * Returns null when the person has no camp to show a camp home for (the camp setup flow answers that case).
 */
export async function getHomeData(session: Session): Promise<HomeData | null> {
  const context = await landingContext(session);
  const kind: HomeKind = homeKindFor(context.facts, context.access);
  const firstName = session.user.firstName;

  if (kind === 'parent') {
    return parentHome(session.user.id, firstName);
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

  return {
    kind: 'admin',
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
    checkInsByDay: facts.checkInsByDay,
    tasks: await tasksFor(actor, camp.today, ADMIN_TASK_ROWS),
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

async function parentHome(userId: string, firstName: string): Promise<HomeData> {
  const { pool } = getRuntime();
  const children: ParentChild[] = [];
  for (const camp of await guardedCamps(pool, userId)) {
    const today: LocalDate = toLocalDate(new Date(), camp.timezone);
    for (const child of await guardedChildren(pool, userId, camp.orgId)) {
      const schedule: ChildSession[] = await childSchedule(pool, userId, camp.orgId, child.id);
      const thisWeek = classesOnCampDays(
        schedule.map(s => ({
          id: `${child.id}:${s.startsAt}`,
          className: s.className,
          startsAt: s.startsAt,
          location: s.location,
        })),
        today,
        WEEK_DAYS,
        camp.timezone,
      );
      children.push({
        id: child.id,
        givenName: child.givenName,
        familyName: child.familyName,
        campId: camp.orgId,
        campName: camp.name,
        timeZone: camp.timezone,
        thisWeek,
      });
    }
  }

  return { kind: 'parent', firstName, children };
}

/** Visible open tasks for the actor, or null when they may not read tasks. Boards come from the Boards page's own list (membership applied). */
async function tasksFor(
  actor: Actor,
  today: LocalDate,
  limit: number,
  assigneeId?: string,
): Promise<TaskSummary | null> {
  if (!authorize(actor, 'tasks:read').allow) {
    return null;
  }
  const { kanban } = getRuntime().services;
  const boards: Board[] = await kanban.listBoards(actor);
  const tasks: Task[] = (await Promise.all(boards.map(board => kanban.listTasks(actor, board.id)))).flat();
  const visible = visibleTasksFor(actor, boards, tasks, today).filter(
    task => assigneeId === undefined || task.assigneeId === assigneeId,
  );

  return summarizeTasks(visible, limit);
}

function todayAtCamp(onSite: number | null, checkedInToday: number | null): TodayAtCamp | null {
  return onSite === null && checkedInToday === null ? null : { onSite, checkedInToday };
}
