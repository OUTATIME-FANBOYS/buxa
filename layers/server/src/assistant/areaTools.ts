import type { Class } from '@buxa/contracts';
import { z } from 'zod';
import { createStaffReports } from '../reports/StaffReports';
import { classRows } from './classRows';
import { allTasks, taskView, unwrap } from './toolKit';
import type { ReadTool, ToolContext } from './tools';

/**
 * The read tools for the other areas. Where the records behind an answer are children's (placement, who is on site), the model gets
 * counts only: the names stay on the screens that already show them.
 */

const STAFF_ROLES = ['instructor', 'organizer', 'admin_staff'];
const DUE_SOON_DAYS = 7;

const plusDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The camp's day now. */
export async function campDayOf(ctx: ToolContext): Promise<string> {
  const { timeZone } = await ctx.campClock();

  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(ctx.now());
}

/** The campers with no group in each session that has groups, counted the way the camp's home counts them. */
export async function unplacedBySession(ctx: ToolContext) {
  const { groups, people, actor } = ctx;
  if (!groups || !people) {
    return [];
  }
  const campers = (await people.list(actor, { role: 'camper' })).filter(person => !person.archived);
  const rows: Array<{ id: string; name: string; unplaced: number; personIds: string[] }> = [];
  for (const session of unwrap(await ctx.classes.listSessions(actor))) {
    if (session.status === 'archived' || unwrap(await groups.listGroups(actor, session.id)).length === 0) {
      continue;
    }
    const placed = new Set(
      unwrap(await groups.listAssignments(actor, session.id))
        .filter(a => a.role === 'camper')
        .map(a => a.personId),
    );
    const personIds = campers.filter(camper => !placed.has(camper.id)).map(camper => camper.id);
    rows.push({ id: session.id, name: session.name, unplaced: personIds.length, personIds });
  }

  return rows;
}

export async function classesWithoutInstructor(ctx: ToolContext) {
  const days: Class[] = [];
  for (const session of unwrap(await ctx.classes.listSessions(ctx.actor))) {
    days.push(...unwrap(await ctx.classes.listClasses(ctx.actor, session.id)));
  }
  const { timeZone, clockFormat } = await ctx.campClock();

  return classRows(days, timeZone, clockFormat).filter(row => row.meetingsWithoutInstructor > 0);
}

export async function dueTasks(ctx: ToolContext) {
  const today = await campDayOf(ctx);
  const soon = plusDays(today, DUE_SOON_DAYS);
  const boards = await ctx.kanban.listBoards(ctx.actor);
  const columns = new Map(boards.flatMap(b => b.columns.map(c => [c.id, c] as const)));

  const projects = new Map(boards.map(b => [b.id, b.name]));

  return (await allTasks(ctx))
    .filter(
      ({ task }) =>
        !task.archived && task.due !== null && task.due <= soon && columns.get(task.columnId)?.kind !== 'done',
    )
    .map(({ boardId, task }) => ({
      ...taskView(boardId, task),
      column: columns.get(task.columnId)?.name,
      project: projects.get(boardId),
      when: (task.due ?? '') < today ? 'overdue' : 'due soon',
    }));
}

const none = z.object({}).strict();

export const AREA_TOOLS: ReadTool[] = [
  {
    kind: 'read',
    name: 'staffing.gaps',
    description: 'List classes with meetings that have no instructor: the same fields as classes.list.',
    pageSize: 100,
    args: none,
    run: ctx => classesWithoutInstructor(ctx),
  },
  {
    kind: 'read',
    name: 'tasks.due',
    description: `List unfinished tasks that are overdue or due in the next ${DUE_SOON_DAYS} days.`,
    args: none,
    run: ctx => dueTasks(ctx),
  },
  {
    kind: 'read',
    name: 'groups.list',
    description: 'List the groups and rooms of every session: capacity, places filled, and any over capacity.',
    pageSize: 100,
    args: none,
    async run(ctx) {
      const rows = [];
      for (const session of unwrap(await ctx.classes.listSessions(ctx.actor))) {
        if (!ctx.groups || session.status === 'archived') {
          continue;
        }
        const lists = [
          ['group', unwrap(await ctx.groups.listGroups(ctx.actor, session.id))],
          ['room', unwrap(await ctx.groups.listRooms(ctx.actor, session.id))],
        ] as const;
        for (const [kind, items] of lists) {
          rows.push(
            ...items.map(item => ({
              id: item.id,
              kind,
              sessionName: session.name,
              name: item.name,
              capacity: item.capacity,
              filled: item.campers,
              over: item.campers > item.capacity,
            })),
          );
        }
      }

      return rows;
    },
  },
  {
    kind: 'read',
    name: 'placement.summary',
    description: 'For each session with groups, how many children are not yet in a group. Counts only.',
    args: none,
    async run(ctx) {
      return (await unplacedBySession(ctx)).map(({ id, name, unplaced }) => ({ id, name, unplaced }));
    },
  },
  {
    kind: 'read',
    name: 'attendance.now',
    description:
      'Who is on site now: each adult staff member with the time they arrived, and the number of others. No children.',
    args: none,
    async run(ctx) {
      const entries = ctx.attendance ? await ctx.attendance.onSite(ctx.actor) : [];
      const { timeZone, clockFormat } = await ctx.campClock();
      const time = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
        hourCycle: clockFormat === '12h' ? 'h12' : 'h23',
      });
      // A person is listed only when known to be an adult with a staff role; everyone else is a number.
      const staff = entries.filter(e => e.isMinor === false && e.person.roles.some(r => STAFF_ROLES.includes(r)));

      return [
        ...staff.map(({ person, entry }) => ({
          id: person.id,
          who: `${person.givenName} ${person.familyName}`,
          since: time.format(new Date(entry.checkedInAt)),
        })),
        { id: 'others', who: 'others on site', count: entries.length - staff.length },
      ];
    },
  },
  {
    kind: 'read',
    name: 'people.staff',
    description: 'List the staff of this camp: names and roles. Children and their families are never listed.',
    pageSize: 100,
    args: none,
    async run(ctx) {
      const people = ctx.people ? await ctx.people.list(ctx.actor) : [];

      return people
        .filter(p => !p.archived && p.roles.some(r => STAFF_ROLES.includes(r)))
        .filter(p => !p.roles.some(r => r === 'camper' || r === 'guardian'))
        .map(p => ({ id: p.id, name: `${p.givenName} ${p.familyName}`, roles: p.roles }));
    },
  },
  {
    kind: 'read',
    name: 'reports.capacity',
    description:
      'The capacity report: each class day with its places, how many are taken, waiting and left. Numbers only.',
    pageSize: 100,
    args: none,
    async run(ctx) {
      const reports = createStaffReports({
        classes: ctx.classes,
        attendance: ctx.attendance!,
        timeZoneOf: async () => (await ctx.campClock()).timeZone,
      });
      const report = await reports.capacityByClass(ctx.actor);

      return report.rows.map((row, index) => ({ id: String(index), ...row }));
    },
  },
];
