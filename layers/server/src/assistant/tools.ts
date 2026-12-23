import type { Switches } from './switches';
import type { Class } from '@buxa/contracts';
import type { ClockFormat } from '@buxa/domain';
import { classRows } from './classRows';
import { can, type Actor } from '@buxa/domain';
import {
  BoardDeleteInputSchema,
  ClassInputSchema,
  NewSessionInputSchema,
  TaskUpdateInputSchema,
} from '@buxa/contracts';
import { z } from 'zod';
import type { ClassService } from '../classes/ClassService';
import type { KanbanService } from '../kanban/KanbanService';
import type { AttendanceService } from '../attendance/AttendanceService';
import type { GroupService } from '../groups/GroupService';
import type { PeopleService } from '../people/PeopleService';
import type { Wired } from './catalogue';
import { AREA_TOOLS } from './areaTools';
import { CHANGE_TOOLS, type ChangeTool } from './changeTools';
import { toolAllowed } from './catalogue';
import { AssistantToolError, unwrap, findTask, taskRows, findBoard, taskView } from './toolKit';
import { PLAN_TOOL } from './types';

export { AssistantToolError, taskView } from './toolKit';

/**
 * The assistant's fixed tool list (docs/specs/agents.md, Tools). Each tool is a thin wrapper over one service method, which checks
 * the permission itself. A tool's `permitted` check only lets a draft be made early with a clear refusal; the service still decides
 * on confirm. No tool reads children's data: the projections below pick names, dates and ids, and nothing else.
 */

export const READ_TOOL_NAMES = [
  'classes.list',
  'sessions.list',
  'instructors.list',
  'rooms.list',
  'tasks.list',
  'tasks.get',
  'tasks.due',
  'staffing.gaps',
  'groups.list',
  'placement.summary',
  'attendance.now',
  'people.staff',
  'reports.capacity',
] as const;
export const CHANGE_TOOL_NAMES = [
  'tasks.create',
  'tasks.change',
  'classes.edit',
  'sessions.edit',
  'groups.save',
  'rooms.save',
  'placement.auto',
  'placement.enrol',
] as const;
export const WRITE_TOOL_NAMES = [
  'task.move',
  'task.update',
  'class.create',
  'session.create',
  'session.archive',
  'session.delete',
  'teacher.assign',
  'project.delete',
] as const;
export const TOOL_NAMES = [...READ_TOOL_NAMES, ...WRITE_TOOL_NAMES, ...CHANGE_TOOL_NAMES] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export interface ToolContext {
  actor: Actor;
  classes: ClassService;
  kanban: KanbanService;
  /** Absent where not wired: the tools that need one are then not offered. */
  groups?: GroupService;
  people?: PeopleService;
  attendance?: AttendanceService;
  /**
   * ASSISTANT_CHILD_DATA. Kept for configuration compatibility only: the assistant never receives child-linked task text, whatever this
   * is set to (see taskView). Nothing in the assistant reads it to widen what the model sees.
   */
  childData: boolean;
  instructors: (actor: Actor) => Promise<Array<{ id: string; name: string }>>;
  now: () => Date;
  /** The camp's zone and the person's 12 or 24 hour clock. */
  campClock: () => Promise<{ timeZone: string; clockFormat: ClockFormat }>;
}

export interface ReadTool {
  kind: 'read';
  name: ToolName;
  description: string;
  args: z.ZodType<Record<string, unknown>>;
  run(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown[]>;
  /** Rows in one page, when not PAGE_SIZE. */
  pageSize?: number;
}

export interface WriteTool {
  kind: 'write';
  name: ToolName;
  description: string;
  args: z.ZodType<Record<string, unknown>>;
  /** Cheap check before a draft is made. Returns false when the person's role cannot do this. */
  permitted(actor: Actor): boolean;
  /** Validates the arguments against the live data and returns the final arguments, a summary, and current and next values. */
  prepare(ctx: ToolContext, args: Record<string, unknown>): Promise<Prepared>;
  /** Runs the same service call the screen makes. Returns the id of what changed. */
  run(ctx: ToolContext, args: Record<string, unknown>): Promise<RunResult>;
}

export interface Prepared {
  args: Record<string, unknown>;
  summary: string;
  current: unknown;
  next: unknown;
}

type RunResult = { ok: true; resultId: string | null } | { ok: false; message: string };

export type Tool = ReadTool | WriteTool | ChangeTool;

const uuid = z.string().uuid();
const dayOrNull = z.string().nullable().optional();

/** Shows a session's classes' names and times only, no seats, no campers and no instructors' contact details. */
const READ_TOOLS: ReadTool[] = [
  {
    kind: 'read',
    name: 'sessions.list',
    description: 'List the sessions in this camp: name, first and last day, status and whether the page is public.',
    args: z.object({}).strict(),
    async run(ctx) {
      return unwrap(await ctx.classes.listSessions(ctx.actor)).map(s => ({
        id: s.id,
        name: s.name,
        startsOn: s.startsOn,
        endsOn: s.endsOn,
        status: s.status,
        isPublic: s.isPublic,
      }));
    },
  },
  {
    kind: 'read',
    name: 'classes.list',
    description:
      'List classes, optionally for one session, one row per class: days, camp time, first and last date, number of meetings, location, age range and instructors (an empty list means none).',
    // Series rows are small, and the model gets no second read, so one page holds far more than other lists.
    pageSize: 100,
    args: z.object({ sessionId: uuid.optional() }).strict(),
    async run(ctx, args) {
      const sessionIds = args.sessionId
        ? [args.sessionId as string]
        : unwrap(await ctx.classes.listSessions(ctx.actor)).map(session => session.id);
      const days: Class[] = [];
      for (const sessionId of sessionIds) {
        days.push(...unwrap(await ctx.classes.listClasses(ctx.actor, sessionId)));
      }
      const { timeZone, clockFormat } = await ctx.campClock();

      return classRows(days, timeZone, clockFormat);
    },
  },
  {
    kind: 'read',
    name: 'instructors.list',
    description: 'List the instructors in this camp: names only.',
    args: z.object({}).strict(),
    async run(ctx) {
      // Only the people who plan classes need the list; the screen's New class form is behind the same permission.
      if (!can(ctx.actor, 'classes:manage')) {
        throw new AssistantToolError('Your role cannot do this');
      }

      return (await ctx.instructors(ctx.actor)).map(i => ({ id: i.id, name: i.name }));
    },
  },
  {
    kind: 'read',
    name: 'rooms.list',
    description: 'List the rooms classes are held in: names only.',
    args: z.object({}).strict(),
    async run(ctx) {
      const rooms = new Set<string>();
      for (const session of unwrap(await ctx.classes.listSessions(ctx.actor))) {
        for (const c of unwrap(await ctx.classes.listClasses(ctx.actor, session.id))) {
          rooms.add(c.location);
        }
      }

      return [...rooms].sort().map(name => ({ id: name, name }));
    },
  },
  {
    kind: 'read',
    name: 'tasks.list',
    description: 'List tasks, optionally on one project: title, description, column, priority, dates and assignee id.',
    args: z.object({ boardId: uuid.optional() }).strict(),
    async run(ctx, args) {
      return taskRows(ctx, args.boardId as string | undefined);
    },
  },
  {
    kind: 'read',
    name: 'tasks.get',
    description: 'Get one task by id: the same fields as tasks.list.',
    args: z.object({ taskId: uuid }).strict(),
    async run(ctx, args) {
      const task = await findTask(ctx, args.taskId as string);
      const project = (await findBoard(ctx, task.boardId)).name;

      return [{ ...taskView(task.boardId, task), project }];
    },
  },
];

const TASK_PATCH_FIELDS = ['title', 'description', 'priority', 'assigneeId', 'start', 'due', 'archived'] as const;

const WRITE_TOOLS: WriteTool[] = [
  {
    kind: 'write',
    name: 'task.update',
    description: 'Change a task: title, description, priority, assignee, start and due day, or archived.',
    args: z
      .object({
        taskId: uuid,
        expectedVersion: z.number().int().min(1).optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        priority: z.string().optional(),
        assigneeId: uuid.nullable().optional(),
        start: dayOrNull,
        due: dayOrNull,
        archived: z.boolean().optional(),
      })
      .strict(),
    permitted: actor => can(actor, 'tasks:update'),
    async prepare(ctx, args) {
      const current = await findTask(ctx, args.taskId as string);
      const patch = Object.fromEntries(TASK_PATCH_FIELDS.filter(f => args[f] !== undefined).map(f => [f, args[f]]));
      const expectedVersion = (args.expectedVersion as number | undefined) ?? current.version;
      TaskUpdateInputSchema.parse({ expectedVersion, ...patch });
      const next = { ...taskView(current.boardId, current), ...patch };

      return {
        args: { taskId: args.taskId, expectedVersion, ...patch },
        summary: `Change task "${taskView(current.boardId, current).title}"`,
        current: taskView(current.boardId, current),
        next,
      };
    },
    async run(ctx, args) {
      const { taskId, ...patch } = args;
      const outcome = await ctx.kanban.updateTask(ctx.actor, taskId as string, patch);
      if (outcome.kind === 'conflict') {
        return { ok: false, message: 'The task changed since the draft was made. Reload it and ask again.' };
      }

      return { ok: true, resultId: taskId as string };
    },
  },
  {
    kind: 'write',
    name: 'task.move',
    description: 'Move a task to another column, optionally before another task.',
    args: z
      .object({
        taskId: uuid,
        columnId: uuid,
        beforeTaskId: uuid.nullable().optional(),
        expectedVersion: z.number().int().min(1).optional(),
      })
      .strict(),
    permitted: actor => can(actor, 'tasks:move'),
    async prepare(ctx, args) {
      const current = await findTask(ctx, args.taskId as string);
      const expectedVersion = (args.expectedVersion as number | undefined) ?? current.version;
      const next = { ...taskView(current.boardId, current), columnId: args.columnId };

      return {
        args: {
          taskId: args.taskId,
          columnId: args.columnId,
          beforeTaskId: args.beforeTaskId ?? null,
          expectedVersion,
        },
        summary: `Move task "${taskView(current.boardId, current).title}"`,
        current: taskView(current.boardId, current),
        next,
      };
    },
    async run(ctx, args) {
      const { taskId, ...patch } = args;
      const outcome = await ctx.kanban.updateTask(ctx.actor, taskId as string, patch);
      if (outcome.kind === 'conflict') {
        return { ok: false, message: 'The task changed since the draft was made. Reload it and ask again.' };
      }

      return { ok: true, resultId: taskId as string };
    },
  },
  {
    kind: 'write',
    name: 'class.create',
    description:
      'Create a class in a session: name, age range, capacity, start and end instants, location, instructors.',
    args: z.object({ sessionId: uuid }).passthrough(),
    permitted: actor => can(actor, 'classes:manage'),
    async prepare(ctx, args) {
      const { sessionId, ...rest } = args;
      const input = ClassInputSchema.parse(rest);
      const session = unwrap(await ctx.classes.getSession(ctx.actor, sessionId as string));

      return {
        args: { sessionId, ...input },
        summary: `Create class "${input.name}" in session "${session.name}"`,
        current: null,
        next: { sessionName: session.name, ...input },
      };
    },
    async run(ctx, args) {
      const { sessionId, ...input } = args;
      const created = unwrap(await ctx.classes.addClass(ctx.actor, sessionId as string, ClassInputSchema.parse(input)));

      return { ok: true, resultId: created.id };
    },
  },
  {
    kind: 'write',
    name: 'session.create',
    description: 'Create a draft session: name, description, first and last day, and whether its page is public.',
    args: z
      .object({
        name: z.string(),
        description: z.string().optional(),
        startsOn: z.string(),
        endsOn: z.string(),
        isPublic: z.boolean().optional(),
      })
      .strict(),
    permitted: actor => can(actor, 'classes:manage'),
    prepare(_ctx, args) {
      const input = NewSessionInputSchema.parse(args);

      return Promise.resolve({
        args: { ...input },
        summary: `Create session "${input.name}"`,
        current: null,
        next: { name: input.name, startsOn: input.startsOn, endsOn: input.endsOn, isPublic: input.isPublic ?? false },
      });
    },
    async run(ctx, args) {
      const created = unwrap(await ctx.classes.createSession(ctx.actor, NewSessionInputSchema.parse(args)));

      return { ok: true, resultId: created.id };
    },
  },
  {
    kind: 'write',
    name: 'session.archive',
    description: 'Archive a session (hide it from registration), or unarchive it with archived set to false.',
    args: z.object({ sessionId: uuid, archived: z.boolean() }).strict(),
    permitted: actor => can(actor, 'classes:manage'),
    async prepare(ctx, args) {
      const session = unwrap(await ctx.classes.getSession(ctx.actor, args.sessionId as string));
      const archived = args.archived as boolean;

      return {
        args: { sessionId: args.sessionId, archived },
        summary: `${archived ? 'Archive' : 'Unarchive'} session "${session.name}"`,
        current: { name: session.name, status: session.status },
        next: { name: session.name, archived },
      };
    },
    async run(ctx, args) {
      const session = unwrap(
        await ctx.classes.setSessionArchived(ctx.actor, args.sessionId as string, args.archived as boolean),
      );

      return { ok: true, resultId: session.id };
    },
  },
  {
    kind: 'write',
    name: 'session.delete',
    description: 'Delete a session and its classes. Owner only. confirmName must match the session name exactly.',
    args: z.object({ sessionId: uuid, confirmName: z.string() }).strict(),
    permitted: actor => actor.role === 'owner',
    async prepare(ctx, args) {
      const session = unwrap(await ctx.classes.getSession(ctx.actor, args.sessionId as string));

      return {
        args: { sessionId: args.sessionId, confirmName: args.confirmName },
        summary: `Delete session "${session.name}" and its classes`,
        current: { name: session.name, classCount: session.classCount },
        next: null,
      };
    },
    async run(ctx, args) {
      unwrap(
        await ctx.classes.deleteSessionWithClasses(ctx.actor, args.sessionId as string, args.confirmName as string),
      );

      return { ok: true, resultId: args.sessionId as string };
    },
  },
  {
    kind: 'write',
    name: 'teacher.assign',
    description: 'Set the instructors of a class (their person ids). Replaces the current list.',
    args: z.object({ classId: uuid, instructorIds: z.array(uuid).max(20) }).strict(),
    permitted: actor => can(actor, 'classes:manage'),
    async prepare(ctx, args) {
      const current = unwrap(await ctx.classes.getClass(ctx.actor, args.classId as string));
      const instructorIds = args.instructorIds as string[];

      return {
        args: { classId: args.classId, instructorIds },
        summary: `Set instructors of class "${current.name}"`,
        current: { name: current.name, instructorIds: current.instructorIds },
        next: { name: current.name, instructorIds },
      };
    },
    async run(ctx, args) {
      const current = unwrap(await ctx.classes.getClass(ctx.actor, args.classId as string));
      const input = ClassInputSchema.parse({
        name: current.name,
        ageRange: current.ageRange,
        capacity: current.capacity,
        startsAt: current.startsAt,
        endsAt: current.endsAt,
        location: current.location,
        instructorIds: args.instructorIds,
      });
      unwrap(await ctx.classes.updateClass(ctx.actor, args.classId as string, input));

      return { ok: true, resultId: args.classId as string };
    },
  },
  {
    kind: 'write',
    name: 'project.delete',
    description: 'Delete a project (board) and its tasks. Owner only.',
    args: z.object({ boardId: uuid, expectedVersion: z.number().int().min(1).optional() }).strict(),
    permitted: actor => actor.role === 'owner',
    async prepare(ctx, args) {
      const board = await findBoard(ctx, args.boardId as string);
      const expectedVersion = (args.expectedVersion as number | undefined) ?? board.version;
      BoardDeleteInputSchema.parse({ expectedVersion });

      return {
        args: { boardId: args.boardId, expectedVersion },
        summary: `Delete project "${board.name}" and its tasks`,
        current: { name: board.name, version: board.version },
        next: null,
      };
    },
    async run(ctx, args) {
      const outcome = await ctx.kanban.deleteBoard(ctx.actor, args.boardId as string, {
        expectedVersion: args.expectedVersion,
      });
      if (outcome.kind === 'conflict') {
        return { ok: false, message: 'The project changed since the draft was made. Reload it and ask again.' };
      }

      return { ok: true, resultId: args.boardId as string };
    },
  },
];

export const TOOLS: readonly Tool[] = [...READ_TOOLS, ...AREA_TOOLS, ...WRITE_TOOLS, ...CHANGE_TOOLS];

export function findTool(name: string): Tool | undefined {
  return TOOLS.find(tool => tool.name === name);
}

const PROPOSE_DESCRIPTION = [
  'Draft a new session and its classes. Nothing is saved: the person reviews the draft and creates it with a button.',
  'One session per call. For several sessions, call it once for each, in the same reply. Use classes: [] when none are wanted yet.',
  'args: { name, startDate (YYYY-MM-DD), endDate, ageMin, ageMax, classes: [{ name, days: [1..7, Monday is 1], startTime (HH:MM),',
  'endTime, room, places, instructor (name) }] }. Leave out what you do not know.',
  'Call it directly with names; the server finds the rooms and instructors, so do not list them first.',
].join(' ');

/** The fixed list the model is told about: names and descriptions only. `propose` adds the draft tool, for people who may create. */
/**
 * The tools the model is told about. With an actor, only those this person may use: a tool they lack is not in the request at all,
 * and the service checks again when one is called. Change tools only propose; they are offered to whoever may apply them.
 */
export function describeTools(
  offered: { writes?: boolean; propose?: boolean; actor?: Actor; wired?: Wired; switches?: Switches } = {
    writes: true,
  },
): Array<{ name: string; description: string; kind: 'read' | 'write' }> {
  const { actor, wired } = offered;
  const listed = TOOLS.filter(
    tool =>
      (tool.kind !== 'write' || 'change' in tool || offered.writes) &&
      (!actor || toolAllowed(tool.name, actor, wired, offered.switches)),
  ).map(tool => ({
    name: tool.name,
    description:
      tool.kind === 'read'
        ? `${tool.description} A page holds up to 25 rows. Pass the cursor from a result's page to get the next page.`
        : tool.description,
    kind: tool.kind === 'read' ? ('read' as const) : ('write' as const),
  }));

  return offered.propose ? [...listed, { name: PLAN_TOOL, description: PROPOSE_DESCRIPTION, kind: 'write' }] : listed;
}
