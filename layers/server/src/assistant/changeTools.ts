import {
  AssignInputSchema,
  GroupInputSchema,
  NewSeriesInputSchema,
  NewSessionInputSchema,
  RoomInputSchema,
  TaskCreateInputSchema,
  type Board,
  type Series,
  type Session,
  type Task,
} from '@buxa/contracts';
import { planAutoPlacement } from '@buxa/domain';
import { z } from 'zod';
import { HIDDEN_TITLE } from '../kanban/presentTask';
import { campDayOf, unplacedBySession } from './areaTools';
import { AssistantToolError, unwrap, allTasks } from './toolKit';
import type { ToolContext, ToolName } from './tools';

/**
 * The changes the assistant can propose. `plan` reads and returns a list of items, each old value to new, and saves nothing. `apply`
 * makes one item through the same service call the screen makes, after checking that the record is as it was when proposed.
 *
 * The model names things (a task, a class, a child) rather than passing ids: it gets one round of tool calls, so it cannot look an id
 * up first, and it is never given a child's id at all. The server matches each name against what this person can see.
 */

export interface ChangeItem {
  key: string;
  label: string;
  changes: Array<{ field: string; from: string; to: string }>;
  /** What apply needs, including the state the record had. Never sent to the browser or the model. */
  args: Record<string, unknown>;
  /** Something to check before applying, such as a date on a weekend. */
  note?: string;
  boardId?: string;
  taskId?: string;
}

export interface ChangePlan {
  title: string;
  items: ChangeItem[];
  /** Things asked for that cannot be done, and why. */
  blocked: Array<{ label: string; reason: string }>;
}

export type ApplyResult =
  | { state: 'done'; resultId?: string; undo?: Record<string, unknown> }
  | { state: 'skipped' | 'failed'; message: string };

export type CheckResult = { item: ChangeItem } | { question: string; choices: Array<{ id: string; label: string }> };

export interface ChangeTool {
  kind: 'write';
  change: true;
  name: ToolName;
  description: string;
  args: z.ZodType<Record<string, unknown>>;
  plan(ctx: ToolContext, args: Record<string, unknown>): Promise<ChangePlan>;
  apply(ctx: ToolContext, item: ChangeItem): Promise<ApplyResult>;
  /**
   * Looks for a problem the person can settle before anything is saved. With their answer (a choice id), returns the item changed to
   * match it.
   */
  check?(ctx: ToolContext, item: ChangeItem, answer?: string): Promise<CheckResult>;
  /** Puts one applied item back, from what `apply` returned, unless it has been edited since. */
  undo?(ctx: ToolContext, token: Record<string, unknown>): Promise<ApplyResult>;
}

export const CHANGED_SINCE = 'Changed since this was proposed, so it was left as it is.';
const MAX_ITEMS = 50;

const name = z.string().trim().min(1).max(200);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a day written YYYY-MM-DD.');
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24 hour time, such as 14:30.');

const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();

/** The one thing called `query` (or with that id). More than one, or none, is refused with what to say instead. */
export function resolveOne<T extends { id: string }>(
  items: readonly T[],
  query: string,
  nameOf: (item: T) => string,
  what: string,
  /** How a match may be listed back. The refusal is saved in the chat, so it must be safe to send to the model. */
  listAs: (item: T) => string = nameOf,
): T {
  const wanted = fold(query);
  const exact = items.filter(item => item.id === query || fold(nameOf(item)) === wanted);
  const found = exact.length > 0 ? exact : items.filter(item => fold(nameOf(item)).includes(wanted));
  if (found.length === 1) {
    return found[0];
  }
  if (found.length === 0) {
    throw new AssistantToolError(`There is no ${what} called "${query}".`);
  }
  throw new AssistantToolError(
    `More than one ${what} matches "${query}": ${found.slice(0, 5).map(listAs).join(', ')}. Say which.`,
  );
}

/** A day as a person reads it, with its weekday so a mistaken date is noticed. */
export function sayDay(value: string | null): string {
  return value === null
    ? 'none'
    : new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
        new Date(`${value}T00:00:00Z`),
      );
}

/** There is no camp holiday list, so only weekends and days already past are pointed out. */
export function dayNote(value: string, today: string): string | undefined {
  const weekday = new Date(`${value}T00:00:00Z`).getUTCDay();
  const notes = [
    ...(weekday === 0 || weekday === 6 ? ['is at the weekend'] : []),
    ...(value < today ? ['is in the past'] : []),
  ];

  return notes.length > 0 ? `${sayDay(value)} ${notes.join(' and ')}.` : undefined;
}

const say = (value: unknown): string =>
  value === null || value === undefined || value === '' ? 'none' : String(value);

/** The fields that change, as old to new. */
function differences(
  labels: Record<string, string>,
  from: Record<string, unknown>,
  to: Record<string, unknown>,
  show: (field: string, value: unknown) => string = (_field, value) => say(value),
): ChangeItem['changes'] {
  return Object.entries(labels)
    .filter(([field]) => JSON.stringify(from[field] ?? null) !== JSON.stringify(to[field] ?? null))
    .map(([field, label]) => ({ field: label, from: show(field, from[field]), to: show(field, to[field]) }));
}

function assertChanges(items: ChangeItem[], blocked: ChangePlan['blocked']): void {
  if (items.length === 0 && blocked.length === 0) {
    throw new AssistantToolError('Nothing would change.');
  }
  if (items.length > MAX_ITEMS) {
    throw new AssistantToolError(`That is ${items.length} changes. Ask for ${MAX_ITEMS} or fewer at a time.`);
  }
}

/** A refusal from a service, as one item's result. */
const failed = (outcome: { failure: { message: string } }): ApplyResult => ({
  state: 'failed',
  message: outcome.failure.message,
});

/* ---- tasks ---- */

const columnName = (board: Board, id: string) => board.columns.find(c => c.id === id)?.name ?? 'a column';

async function boardNamed(ctx: ToolContext, query: string): Promise<Board> {
  return resolveOne(await ctx.kanban.listBoards(ctx.actor), query, b => b.name, 'project');
}

async function personNamed(ctx: ToolContext, query: string) {
  return resolveOne(await ctx.kanban.listCampPeople(ctx.actor), query, p => p.name, 'person');
}

/** The fields a proposal may change, as stored on the task. */
const taskFields = (task: Task) => ({ columnId: task.columnId, assigneeId: task.assigneeId, due: task.due });

const tasksChange: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'tasks.change',
  description:
    'Propose moving, reassigning or changing the due day of tasks. Pick the tasks by title (`tasks`), or by `overdue`, `board`, `inColumn` or `assignedTo`. Put the new values in `set`: a column name, a person name, or a due day.',
  args: z
    .object({
      tasks: z.array(name).max(MAX_ITEMS).optional(),
      overdue: z.boolean().optional(),
      board: name.optional(),
      inColumn: name.optional(),
      assignedTo: name.optional(),
      set: z
        .object({ column: name.optional(), assignee: name.nullable().optional(), due: day.nullable().optional() })
        .strict(),
    })
    .strict()
    .refine(v => v.tasks?.length || v.overdue || v.inColumn || v.assignedTo, 'Say which tasks to change.')
    .refine(v => Object.keys(v.set).length > 0, 'Say what to change them to.'),
  async plan(ctx, raw) {
    const args = raw as {
      tasks?: string[];
      overdue?: boolean;
      board?: string;
      inColumn?: string;
      assignedTo?: string;
      set: { column?: string; assignee?: string | null; due?: string | null };
    };
    const boards = await ctx.kanban.listBoards(ctx.actor);
    const onBoard = args.board ? await boardNamed(ctx, args.board) : undefined;
    const today = await campDayOf(ctx);
    const holder = args.assignedTo ? await personNamed(ctx, args.assignedTo) : undefined;
    const assignee =
      typeof args.set.assignee === 'string' ? await personNamed(ctx, args.set.assignee) : args.set.assignee;
    const people = new Map((await ctx.kanban.listCampPeople(ctx.actor)).map(p => [p.id, p.name]));
    let chosen = (await allTasks(ctx, onBoard?.id))
      .map(({ boardId, task }) => ({ board: boards.find(b => b.id === boardId)!, task }))
      .filter(({ task }) => !task.archived);
    if (args.tasks?.length) {
      const rows = chosen.map(row => ({ ...row, id: row.task.id }));
      chosen = args.tasks.map(query =>
        resolveOne(
          rows,
          query,
          row => row.task.title,
          'task',
          row => (row.task.mentionsCamper ? HIDDEN_TITLE : row.task.title),
        ),
      );
    }
    chosen = chosen.filter(
      ({ board, task }) =>
        (!args.overdue ||
          (task.due !== null &&
            task.due < today &&
            board.columns.find(c => c.id === task.columnId)?.kind !== 'done')) &&
        (!args.inColumn || fold(columnName(board, task.columnId)) === fold(args.inColumn)) &&
        (!holder || task.assigneeId === holder.id),
    );

    const items: ChangeItem[] = [];
    const blocked: ChangePlan['blocked'] = [];
    for (const { board, task } of chosen) {
      const column = args.set.column ? board.columns.find(c => fold(c.name) === fold(args.set.column!)) : undefined;
      if (args.set.column && !column) {
        blocked.push({ label: task.title, reason: `${board.name} has no column "${args.set.column}".` });
        continue;
      }
      const patch = {
        ...(column ? { columnId: column.id } : {}),
        ...(assignee === undefined ? {} : { assigneeId: assignee === null ? null : assignee.id }),
        ...(args.set.due === undefined ? {} : { due: args.set.due }),
      };
      const before = taskFields(task);
      const changes = differences(
        { columnId: 'Column', assigneeId: 'Assignee', due: 'Due' },
        before,
        { ...before, ...patch },
        (field, value) =>
          field === 'columnId'
            ? columnName(board, value as string)
            : field === 'due'
              ? sayDay(value as string | null)
              : value
                ? (people.get(value as string) ?? 'someone')
                : 'nobody',
      );
      if (changes.length > 0) {
        items.push({
          key: task.id,
          label: task.title,
          changes,
          args: { taskId: task.id, version: task.version, patch, before },
          note: args.set.due ? dayNote(args.set.due, today) : undefined,
          boardId: board.id,
          taskId: task.id,
        });
      }
    }
    assertChanges(items, blocked);

    return { title: `Change ${items.length} ${items.length === 1 ? 'task' : 'tasks'}`, items, blocked };
  },
  async apply(ctx, item) {
    const { taskId, version, patch, before } = item.args as {
      taskId: string;
      version: number;
      patch: Record<string, unknown>;
      before: Record<string, unknown>;
    };
    const outcome = await ctx.kanban.updateTask(ctx.actor, taskId, { expectedVersion: version, ...patch });
    if (outcome.kind === 'conflict') {
      return { state: 'skipped', message: CHANGED_SINCE };
    }
    const back = Object.fromEntries(Object.keys(patch).map(field => [field, before[field]]));

    return { state: 'done', undo: { taskId, version: outcome.task.version, patch: back } };
  },
  // The earlier column is restored; the card's place within it is not.
  async undo(ctx, token) {
    const { taskId, version, patch } = token as { taskId: string; version: number; patch: object };
    const outcome = await ctx.kanban.updateTask(ctx.actor, taskId, { expectedVersion: version, ...patch });

    return outcome.kind === 'conflict'
      ? { state: 'skipped', message: 'Edited since, so it was left as it is.' }
      : { state: 'done' };
  },
};

const tasksCreate: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'tasks.create',
  description: 'Propose new tasks on one project: each a title, and optionally a column, an assignee and a due day.',
  args: z
    .object({
      board: name,
      tasks: z
        .array(
          z.object({ title: name, column: name.optional(), assignee: name.optional(), due: day.optional() }).strict(),
        )
        .min(1)
        .max(MAX_ITEMS),
    })
    .strict(),
  async plan(ctx, raw) {
    const args = raw as {
      board: string;
      tasks: Array<{ title: string; column?: string; assignee?: string; due?: string }>;
    };
    const board = await boardNamed(ctx, args.board);
    const today = await campDayOf(ctx);
    const items: ChangeItem[] = [];
    for (const [index, task] of args.tasks.entries()) {
      const column = task.column ? resolveOne(board.columns, task.column, c => c.name, 'column') : board.columns[0];
      const assignee = task.assignee ? await personNamed(ctx, task.assignee) : null;
      const input = TaskCreateInputSchema.parse({
        columnId: column?.id,
        title: task.title,
        assigneeId: assignee?.id ?? null,
        due: task.due ?? null,
      });
      items.push({
        key: String(index),
        label: task.title,
        changes: differences(
          { board: 'Project', column: 'Column', assignee: 'Assignee', due: 'Due' },
          {},
          { board: board.name, column: column?.name, assignee: assignee?.name, due: task.due ?? null },
          (field, value) => (field === 'due' ? sayDay((value as string | null) ?? null) : say(value)),
        ),
        args: { boardId: board.id, input },
        note: task.due ? dayNote(task.due, today) : undefined,
        boardId: board.id,
      });
    }
    assertChanges(items, []);

    return {
      title: `Add ${items.length} ${items.length === 1 ? 'task' : 'tasks'} to ${board.name}`,
      items,
      blocked: [],
    };
  },
  async apply(ctx, item) {
    const { boardId, input } = item.args as { boardId: string; input: object };
    const task = await ctx.kanban.createTask(ctx.actor, boardId, input);

    return { state: 'done', resultId: task.id };
  },
};

/* ---- sessions and classes ---- */

async function sessionNamed(ctx: ToolContext, query: string): Promise<Session> {
  return resolveOne(unwrap(await ctx.classes.listSessions(ctx.actor)), query, s => s.name, 'session');
}

async function seriesNamed(ctx: ToolContext, query: string, session?: string): Promise<Series> {
  const sessions = session ? [await sessionNamed(ctx, session)] : unwrap(await ctx.classes.listSessions(ctx.actor));
  const all: Series[] = [];
  for (const one of sessions) {
    all.push(...unwrap(await ctx.classes.listSeries(ctx.actor, one.id)));
  }

  return resolveOne(all, query, s => s.name, 'class');
}

const seriesInput = (series: Series) => ({
  name: series.name,
  ageRange: series.ageRange,
  capacity: series.capacity,
  location: series.location,
  instructorIds: series.instructorIds,
  weekdays: series.weekdays,
  startsAt: series.startsLocal,
  endsAt: series.endsLocal,
});

const classesEdit: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'classes.edit',
  description:
    'Propose changing one class: name, location, places (capacity), start or end time (24 hour camp time), or its instructor.',
  args: z
    .object({
      class: name,
      session: name.optional(),
      set: z
        .object({
          name: name.optional(),
          location: name.optional(),
          capacity: z.number().int().optional(),
          startTime: clockTime.optional(),
          endTime: clockTime.optional(),
          instructor: name.optional(),
        })
        .strict(),
    })
    .strict(),
  async plan(ctx, raw) {
    const args = raw as {
      class: string;
      session?: string;
      set: {
        name?: string;
        location?: string;
        capacity?: number;
        startTime?: string;
        endTime?: string;
        instructor?: string;
      };
    };
    const series = await seriesNamed(ctx, args.class, args.session);
    const people = await ctx.instructors(ctx.actor);
    const instructor = args.set.instructor
      ? resolveOne(people, args.set.instructor, p => p.name, 'instructor')
      : undefined;
    const before = seriesInput(series);
    const at = (local: string, time?: string) => (time ? `${local.slice(0, 11)}${time}` : local);
    const input = NewSeriesInputSchema.parse({
      ...before,
      ...(args.set.name ? { name: args.set.name } : {}),
      ...(args.set.location ? { location: args.set.location } : {}),
      ...(args.set.capacity ? { capacity: args.set.capacity } : {}),
      ...(instructor ? { instructorIds: [instructor.id] } : {}),
      startsAt: at(before.startsAt, args.set.startTime),
      endsAt: at(before.endsAt, args.set.endTime),
    });
    const changes = differences(
      {
        name: 'Name',
        location: 'Location',
        capacity: 'Places',
        startsAt: 'Starts',
        endsAt: 'Ends',
        instructorIds: 'Instructor',
      },
      before,
      input,
      (field, value) =>
        field === 'startsAt' || field === 'endsAt'
          ? String(value).slice(11)
          : field === 'instructorIds'
            ? (value as string[]).map(id => people.find(p => p.id === id)?.name ?? 'someone').join(', ') || 'none'
            : say(value),
    );
    const items = changes.length
      ? [{ key: series.id, label: series.name, changes, args: { seriesId: series.id, input, before } }]
      : [];
    assertChanges(items, []);

    return { title: `Change the class ${series.name} in ${series.sessionName}`, items, blocked: [] };
  },
  async apply(ctx, item) {
    const { seriesId, input, before } = item.args as { seriesId: string; input: object; before: object };
    const current = unwrap(await ctx.classes.getSeries(ctx.actor, seriesId));
    if (JSON.stringify(seriesInput(current)) !== JSON.stringify(before)) {
      return { state: 'skipped', message: CHANGED_SINCE };
    }
    const outcome = await ctx.classes.updateSeries(ctx.actor, seriesId, input as never);

    return outcome.ok ? { state: 'done', resultId: seriesId } : failed(outcome);
  },
};

const sessionInput = (s: Session) => ({
  name: s.name,
  description: s.description,
  startsOn: s.startsOn,
  endsOn: s.endsOn,
  isPublic: s.isPublic,
  priceMinor: s.priceMinor,
  priceCurrency: s.priceCurrency,
  ageMin: s.ageMin,
  ageMax: s.ageMax,
  discountType: s.discountType,
  discountValue: s.discountValue,
});

const sessionsEdit: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'sessions.edit',
  description: 'Propose changing one session: its name, description, or first and last day.',
  args: z
    .object({
      session: name,
      set: z
        .object({
          name: name.optional(),
          description: z.string().max(2000).optional(),
          startsOn: day.optional(),
          endsOn: day.optional(),
        })
        .strict(),
    })
    .strict(),
  async plan(ctx, raw) {
    const args = raw as { session: string; set: Record<string, string> };
    const session = await sessionNamed(ctx, args.session);
    const before = sessionInput(session);
    const input = NewSessionInputSchema.parse({ ...before, ...args.set });
    const today = await campDayOf(ctx);
    const changes = differences(
      { name: 'Name', description: 'Description', startsOn: 'First day', endsOn: 'Last day' },
      before,
      { ...before, ...args.set },
      (field, value) => (field.endsWith('On') ? sayDay((value as string | null) ?? null) : say(value)),
    );
    const notes = [args.set.startsOn, args.set.endsOn].flatMap(d => (d ? (dayNote(d, today) ?? []) : []));
    const items = changes.length
      ? [
          {
            key: session.id,
            label: session.name,
            changes,
            args: { sessionId: session.id, input, before },
            note: notes.join(' ') || undefined,
          },
        ]
      : [];
    assertChanges(items, []);

    return { title: `Change the session ${session.name}`, items, blocked: [] };
  },
  async apply(ctx, item) {
    const { sessionId, input, before } = item.args as { sessionId: string; input: object; before: object };
    const current = unwrap(await ctx.classes.getSession(ctx.actor, sessionId));
    if (JSON.stringify(sessionInput(current)) !== JSON.stringify(before)) {
      return { state: 'skipped', message: CHANGED_SINCE };
    }
    const outcome = await ctx.classes.updateSession(ctx.actor, sessionId, input as never);

    return outcome.ok ? { state: 'done', resultId: sessionId } : failed(outcome);
  },
};

/* ---- groups and rooms ---- */

function groupsOf(ctx: ToolContext) {
  if (!ctx.groups) {
    throw new AssistantToolError('Groups are not available.');
  }

  return ctx.groups;
}

const groupInput = (g: { name: string; capacity: number; ratioCampers: number | null; ageRange: unknown }) => ({
  name: g.name,
  capacity: g.capacity,
  ratioCampers: g.ratioCampers,
  ageRange: g.ageRange,
});
const roomInput = (r: { name: string; location: string; capacity: number }) => ({
  name: r.name,
  location: r.location,
  capacity: r.capacity,
});

const groupsSave: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'groups.save',
  description:
    'Propose a new group in a session, or a change to one (name it in `group`): name, places (capacity) and ages. A new group needs a name and places.',
  args: z
    .object({
      session: name,
      group: name.optional(),
      set: z
        .object({
          name: name.optional(),
          capacity: z.number().int().optional(),
          ageMin: z.number().int().optional(),
          ageMax: z.number().int().optional(),
        })
        .strict(),
    })
    .strict(),
  async plan(ctx, raw) {
    const args = raw as {
      session: string;
      group?: string;
      set: { name?: string; capacity?: number; ageMin?: number; ageMax?: number };
    };
    const session = await sessionNamed(ctx, args.session);
    const groups = unwrap(await groupsOf(ctx).listGroups(ctx.actor, session.id));
    const found = args.group ? resolveOne(groups, args.group, g => g.name, 'group') : undefined;
    const before = found ? groupInput(found) : { name: '', capacity: 0, ratioCampers: null, ageRange: null };
    const ages =
      args.set.ageMin !== undefined && args.set.ageMax !== undefined
        ? { ageRange: { minAge: args.set.ageMin, maxAge: args.set.ageMax } }
        : {};
    const input = GroupInputSchema.parse({
      ...before,
      ...(args.set.name ? { name: args.set.name } : {}),
      ...(args.set.capacity ? { capacity: args.set.capacity } : {}),
      ...ages,
    });
    const changes = differences(
      { name: 'Name', capacity: 'Places', ageRange: 'Ages' },
      found ? before : {},
      input,
      (field, value) => {
        const range = value as { minAge: number; maxAge: number } | null;

        return field === 'ageRange' ? (range ? `${range.minAge}–${range.maxAge}` : 'any') : say(value);
      },
    );
    const items = changes.length
      ? [
          {
            key: found?.id ?? 'new',
            label: input.name,
            changes,
            args: { sessionId: session.id, groupId: found?.id ?? null, input, before },
          },
        ]
      : [];
    assertChanges(items, []);

    return { title: `${found ? 'Change' : 'Add'} a group in ${session.name}`, items, blocked: [] };
  },
  async apply(ctx, item) {
    const { sessionId, groupId, input, before } = item.args as {
      sessionId: string;
      groupId: string | null;
      input: never;
      before: object;
    };
    const service = groupsOf(ctx);
    if (groupId) {
      const current = unwrap(await service.listGroups(ctx.actor, sessionId)).find(g => g.id === groupId);
      if (!current || JSON.stringify(groupInput(current)) !== JSON.stringify(before)) {
        return { state: 'skipped', message: CHANGED_SINCE };
      }
    }
    const outcome = groupId
      ? await service.updateGroup(ctx.actor, groupId, input)
      : await service.createGroup(ctx.actor, sessionId, input);

    return outcome.ok ? { state: 'done', resultId: outcome.value.id } : failed(outcome);
  },
};

const roomsSave: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'rooms.save',
  description:
    'Propose a new room in a session, or a change to one (name it in `room`): name, location and places. A new room needs all three.',
  args: z
    .object({
      session: name,
      room: name.optional(),
      set: z
        .object({ name: name.optional(), location: name.optional(), capacity: z.number().int().optional() })
        .strict(),
    })
    .strict(),
  async plan(ctx, raw) {
    const args = raw as {
      session: string;
      room?: string;
      set: { name?: string; location?: string; capacity?: number };
    };
    const session = await sessionNamed(ctx, args.session);
    const rooms = unwrap(await groupsOf(ctx).listRooms(ctx.actor, session.id));
    const found = args.room ? resolveOne(rooms, args.room, r => r.name, 'room') : undefined;
    const before = found ? roomInput(found) : { name: '', location: '', capacity: 0 };
    const input = RoomInputSchema.parse({ ...before, ...args.set });
    const changes = differences({ name: 'Name', location: 'Location', capacity: 'Places' }, found ? before : {}, input);
    const items = changes.length
      ? [
          {
            key: found?.id ?? 'new',
            label: input.name,
            changes,
            args: { sessionId: session.id, roomId: found?.id ?? null, input, before },
          },
        ]
      : [];
    assertChanges(items, []);

    return { title: `${found ? 'Change' : 'Add'} a room in ${session.name}`, items, blocked: [] };
  },
  async apply(ctx, item) {
    const { sessionId, roomId, input, before } = item.args as {
      sessionId: string;
      roomId: string | null;
      input: never;
      before: object;
    };
    const service = groupsOf(ctx);
    if (roomId) {
      const current = unwrap(await service.listRooms(ctx.actor, sessionId)).find(r => r.id === roomId);
      if (!current || JSON.stringify(roomInput(current)) !== JSON.stringify(before)) {
        return { state: 'skipped', message: CHANGED_SINCE };
      }
    }
    const outcome = roomId
      ? await service.updateRoom(ctx.actor, roomId, input)
      : await service.createRoom(ctx.actor, sessionId, input);

    return outcome.ok ? { state: 'done', resultId: outcome.value.id } : failed(outcome);
  },
};

/* ---- placement and enrolment ---- */

export async function namesById(ctx: ToolContext) {
  const people = ctx.people ? await ctx.people.list(ctx.actor, { role: 'camper' }) : [];

  return people.filter(p => !p.archived).map(p => ({ id: p.id, name: `${p.givenName} ${p.familyName}` }));
}

const placementAuto: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'placement.auto',
  description: 'Propose a group and room for every child of one session who has none, using the auto-place check.',
  args: z.object({ session: name }).strict(),
  async plan(ctx, raw) {
    const service = groupsOf(ctx);
    const session = await sessionNamed(ctx, (raw as { session: string }).session);
    const waiting = (await unplacedBySession(ctx)).find(row => row.id === session.id)?.personIds ?? [];
    if (waiting.length === 0) {
      throw new AssistantToolError(`Nobody is waiting for a group in ${session.name}.`);
    }
    const [groups, rooms, assignments, people] = await Promise.all([
      service.listGroups(ctx.actor, session.id).then(unwrap),
      service.listRooms(ctx.actor, session.id).then(unwrap),
      service.listAssignments(ctx.actor, session.id).then(unwrap),
      namesById(ctx),
    ]);
    const fitting = await Promise.all(
      waiting.map(async personId => ({
        personId,
        fittingGroupIds: unwrap(await service.groupsFittingAges(ctx.actor, session.id, [personId])),
      })),
    );
    // The planner's choice of room: the one the group was last placed in, then the one with most space.
    const lastRoom = (groupId: string) => assignments.filter(a => a.groupId === groupId).at(-1)?.roomId ?? null;
    const plan = planAutoPlacement(
      fitting,
      groups.map(g => ({ ...g, lastRoomId: lastRoom(g.id) })),
      rooms,
    );
    const nameOf = new Map(people.map(p => [p.id, p.name]));
    const items: ChangeItem[] = [];
    const blocked: ChangePlan['blocked'] = [];
    const pairs = new Map<string, typeof plan>();
    for (const row of plan) {
      const label = nameOf.get(row.personId) ?? 'A child';
      if (!row.groupId) {
        blocked.push({ label, reason: 'No group fits their age with space left.' });
      } else if (!row.roomId) {
        blocked.push({ label, reason: 'No room has space for them.' });
      } else {
        const key = `${row.groupId}:${row.roomId}`;
        pairs.set(key, [...(pairs.get(key) ?? []), row]);
      }
    }
    // The same dry run the place dialog uses, once for each group and room the plan puts people in.
    for (const rows of pairs.values()) {
      const [first] = rows;
      const groupId = first?.groupId!;
      const roomId = first?.roomId!;
      const preview = unwrap(
        await service.previewPlacements(ctx.actor, {
          sessionId: session.id,
          groupId,
          roomId,
          placements: rows.map(row => ({ personId: row.personId, role: 'camper' as const })),
        }),
      );
      for (const checked of preview.items) {
        const label = nameOf.get(checked.personId) ?? 'A child';
        if (checked.decision.kind !== 'allow') {
          blocked.push({ label, reason: 'The placement check refuses this group and room.' });
          continue;
        }
        items.push({
          key: checked.personId,
          label,
          changes: [
            { field: 'Group', from: 'none', to: groups.find(g => g.id === groupId)?.name ?? 'a group' },
            { field: 'Room', from: 'none', to: rooms.find(r => r.id === roomId)?.name ?? 'a room' },
          ],
          args: AssignInputSchema.parse({
            sessionId: session.id,
            personId: checked.personId,
            role: 'camper',
            groupId,
            roomId,
          }),
        });
      }
    }
    assertChanges(items, blocked);

    return { title: `Place ${items.length} in ${session.name}`, items, blocked };
  },
  // A group or room that has filled since the proposal: offer up to two others with space. The person can also leave the child out.
  async check(ctx, item, answer) {
    const input = AssignInputSchema.parse(item.args);
    const service = groupsOf(ctx);
    const [groups, rooms] = await Promise.all([
      service.listGroups(ctx.actor, input.sessionId).then(unwrap),
      service.listRooms(ctx.actor, input.sessionId).then(unwrap),
    ]);
    const fits = unwrap(await service.groupsFittingAges(ctx.actor, input.sessionId, [input.personId]));
    const free = <T extends { capacity: number; campers: number }>(x: T) => x.capacity > x.campers;
    const picked = {
      ...input,
      groupId: groups.some(g => g.id === answer) ? answer! : input.groupId,
      roomId: rooms.some(r => r.id === answer) ? answer! : input.roomId,
    };
    const group = groups.find(g => g.id === picked.groupId);
    const room = rooms.find(r => r.id === picked.roomId);
    const offer = (items: Array<{ id: string; name: string; capacity: number; campers: number }>) =>
      items.slice(0, 2).map(x => ({ id: x.id, label: `${x.name} (${x.capacity - x.campers} places free)` }));
    if (!group || !free(group)) {
      const others = groups.filter(g => fits.includes(g.id) && free(g));

      return { question: `${group?.name ?? 'The group'} is now full. Which group instead?`, choices: offer(others) };
    }
    if (!room || !free(room)) {
      return {
        question: `${room?.name ?? 'The room'} is now full. Which room instead?`,
        choices: offer(rooms.filter(free)),
      };
    }

    return { item: { ...item, args: picked } };
  },
  async apply(ctx, item) {
    const input = AssignInputSchema.parse(item.args);
    const service = groupsOf(ctx);
    const now = unwrap(await service.listAssignments(ctx.actor, input.sessionId));
    // Assigning again would move them, so someone placed since is left where they are.
    if (now.some(a => a.personId === input.personId)) {
      return { state: 'skipped', message: CHANGED_SINCE };
    }
    const outcome = await service.assign(ctx.actor, input);

    return outcome.ok ? { state: 'done', resultId: outcome.value.id } : failed(outcome);
  },
};

const placementEnrol: ChangeTool = {
  kind: 'write',
  change: true,
  name: 'placement.enrol',
  description: 'Propose enrolling named children in one class. A full class is not joined.',
  args: z.object({ class: name, session: name.optional(), names: z.array(name).min(1).max(MAX_ITEMS) }).strict(),
  async plan(ctx, raw) {
    const args = raw as { class: string; session?: string; names: string[] };
    const series = await seriesNamed(ctx, args.class, args.session);
    const people = await namesById(ctx);
    const enrolled = new Set(
      unwrap(await ctx.classes.listEnrolments(ctx.actor, series.anchorClassId))
        .filter(e => e.status !== 'cancelled')
        .map(e => e.camperId),
    );
    const items: ChangeItem[] = [];
    const blocked: ChangePlan['blocked'] = [];
    for (const query of args.names) {
      const person = resolveOne(people, query, p => p.name, 'child');
      if (enrolled.has(person.id)) {
        blocked.push({ label: person.name, reason: 'Already enrolled or waiting.' });
      } else {
        items.push({
          key: person.id,
          label: person.name,
          changes: [{ field: 'Class', from: 'not enrolled', to: `${series.name} (${series.sessionName})` }],
          args: { classId: series.anchorClassId, camperId: person.id },
        });
      }
    }
    assertChanges(items, blocked);

    return { title: `Enrol ${items.length} in ${series.name}`, items, blocked };
  },
  async apply(ctx, item) {
    const { classId, camperId } = item.args as { classId: string; camperId: string };
    const outcome = await ctx.classes.enrol(ctx.actor, { classId, camperId, waitlistIfFull: false });

    return outcome.ok ? { state: 'done', resultId: outcome.value.id } : failed(outcome);
  },
};

export const CHANGE_TOOLS: ChangeTool[] = [
  tasksChange,
  tasksCreate,
  classesEdit,
  sessionsEdit,
  groupsSave,
  roomsSave,
  placementAuto,
  placementEnrol,
];
