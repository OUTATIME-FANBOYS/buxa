import { z } from 'zod';

/*
 * The staff board (docs/phases/05-staff-board.md), moved from the browser into the database. The shapes follow the browser's
 * types in layers/shared/src/kanban/types.ts, so the screens can read them with little change. Differences are noted on each
 * schema: a browser "project" is a board here, and the browser's per-task history and attachments are not in this slice.
 *
 * PRIVACY: a task has only the fields below. Each input schema is strict, so a field that is not listed (a child's name, a
 * contact detail, a medical note) is refused, not dropped. Titles, descriptions, comments and subtasks are free text staff type;
 * the task form (a later slice) must tell staff not to put children's names or medical notes in them.
 */

export const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const PrioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof PrioritySchema>;

/** What a task in the column means: open work, active work, or done (done sets the task's completedAt). */
export const COLUMN_KINDS = ['open', 'active', 'done'] as const;
export const ColumnKindSchema = z.enum(COLUMN_KINDS);
export type ColumnKind = z.infer<typeof ColumnKindSchema>;

/** Whether a YYYY-MM-DD string is a day that exists (2026-02-30 is refused). */
export function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return false;
  }
  const parsed = new Date(`${day}T00:00:00.000Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

/** A due day must not be before the start day. Either may be missing. ISO days compare as strings. */
export function datesInOrder(start: string | null | undefined, due: string | null | undefined): boolean {
  return !start || !due || due >= start;
}
export const DUE_BEFORE_START = 'Due date can’t be before the start date.';

const DayInputSchema = z.string().refine(isRealDay, 'Choose a valid date.');
const IdSchema = z.string().uuid('Choose one from the list.');
const TitleSchema = z.string().trim().min(1, 'A task needs a title.').max(140, 'Keep titles under 140 characters.');
const DescriptionSchema = z.string().trim().max(4000, 'Keep the description under 4000 characters.');
const CommentBodySchema = z
  .string()
  .trim()
  .min(1, 'Write a comment first.')
  .max(2000, 'Keep comments under 2000 characters.');
const SubtaskTitleSchema = z
  .string()
  .trim()
  .min(1, 'Name the subtask.')
  .max(140, 'Keep subtask titles under 140 characters.');

/* ---------- read shapes ---------- */

/**
 * A column of a board. The list order of a board's columns is their order on screen. `version` starts at 1 and rises with each saved
 * rename, kind change, move or delete; a client sends the version it last saw as `expectedVersion`.
 */
export const ColumnSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  name: z.string(),
  kind: ColumnKindSchema,
});
export type Column = z.infer<typeof ColumnSchema>;

/**
 * A board: one project's columns. `deadline` is a day or null. The browser's "project" is a board here. `version` starts at 1 and rises
 * with each saved rename or edit of the board itself (not with changes to its columns or tasks).
 */
export const BoardSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  name: z.string(),
  description: z.string(),
  deadline: z.string().nullable(),
  createdAt: z.string(),
  columns: z.array(ColumnSchema),
});
export type Board = z.infer<typeof BoardSchema>;

export const SubtaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
});
export type Subtask = z.infer<typeof SubtaskSchema>;

/** A comment on a task. `authorId` is null when the author's login has been removed. */
export const CommentSchema = z.object({
  id: z.string(),
  authorId: z.string().nullable(),
  body: z.string(),
  at: z.string(),
});
export type Comment = z.infer<typeof CommentSchema>;

/**
 * A task. `assigneeId` and `createdBy` are camp members, never campers. `start` and `due` are days or null; `completedAt` is set
 * while the task sits in a done column. `version` starts at 1 and rises by 1 with each saved update or move; a client sends the
 * version it last saw as `expectedVersion` when it changes the task.
 *
 * Child references (see libs/domain/src/childData.ts): `mentionsCamper` is true when the task names a child, for every viewer.
 * `childTextHidden` is true when this viewer may not see that text; then `title`, `description`, subtask titles and comments are
 * replaced with placeholders and `childMentions` is empty. Only a viewer with people:read_child_details gets the names.
 */
export const ChildMentionSchema = z.object({ personId: z.string(), name: z.string() });
export type ChildMention = z.infer<typeof ChildMentionSchema>;

export const TaskSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  boardId: z.string(),
  columnId: z.string(),
  title: z.string(),
  description: z.string(),
  priority: PrioritySchema,
  assigneeId: z.string().nullable(),
  start: z.string().nullable(),
  due: z.string().nullable(),
  archived: z.boolean(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
  subtasks: z.array(SubtaskSchema),
  comments: z.array(CommentSchema),
  mentionsCamper: z.boolean(),
  childTextHidden: z.boolean(),
  childMentions: z.array(ChildMentionSchema),
});
export type Task = z.infer<typeof TaskSchema>;

/**
 * The board's change marker: `changedAt` is when anything on the board last changed (null when nothing has), and `revision` counts
 * every change made to it. Both move together on a write and stay put when nothing is written, so a screen can tell whether to reload.
 */
export const BoardChangesSchema = z.object({
  changedAt: z.string().nullable(),
  revision: z.number().int().min(0),
});
export type BoardChanges = z.infer<typeof BoardChangesSchema>;

/**
 * One line of a board's activity log, written in the same transaction as the change. `taskId` is null once the task is deleted;
 * `taskTitle` keeps the title it had, so the line still reads.
 */
export const ActivityItemSchema = z.object({
  id: z.string(),
  at: z.string(),
  actorId: z.string().nullable(),
  boardId: z.string(),
  taskId: z.string().nullable(),
  taskTitle: z.string().nullable(),
  verb: z.string(),
  detail: z.string(),
});
export type ActivityItem = z.infer<typeof ActivityItemSchema>;

/* ---------- write inputs (strict: an unlisted field is refused) ---------- */

/** A new board, or the whole of one on edit. The browser's project fields: name, description and an optional deadline. */
export const BoardInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name for the board.').max(120, 'Keep the name to 120 characters or fewer.'),
    description: z.string().trim().max(2000, 'Keep the description under 2000 characters.').default(''),
    deadline: DayInputSchema.nullable().default(null),
    /**
     * The camp people who can see the project, picked on creation. The creator is always a member, so they need not be listed.
     * Only camp members can be picked (the database refuses anyone else). Outside people are not offered yet: see ADR 0003.
     */
    memberIds: z.array(IdSchema).max(200, 'Pick fewer people.').optional(),
  })
  .strict();
export type BoardInput = z.output<typeof BoardInputSchema>;

/** A project member as the screens show it: the camp person, their name, and whether they created the project. */
export const ProjectMemberSchema = z.object({
  personId: z.string(),
  name: z.string(),
  role: z.enum(['creator', 'member']),
  access: z.enum(['edit', 'view']),
  addedAt: z.string(),
});
export type ProjectMember = z.infer<typeof ProjectMemberSchema>;

/** Changes a member's access to a project (the creator's cannot change). */
export const SetProjectAccessInputSchema = z.object({
  personId: z.string().uuid(),
  access: z.enum(['edit', 'view']),
});
export type SetProjectAccessInput = z.infer<typeof SetProjectAccessInputSchema>;

/**
 * A camp person as the staff board names them: an assignee, a comment's author, a project member. Names only. Email, phone and every
 * other detail stay in the person record, and a child (a camper) is never listed here: only camp members are.
 */
export const CampPersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Set for someone removed from the camp: named in history, never offered in a picker. */
  removed: z.boolean().optional(),
});
export type CampPerson = z.infer<typeof CampPersonSchema>;

/** Adds one camp person to a project. */
export const AddProjectMemberInputSchema = z.object({ personId: IdSchema }).strict();
export type AddProjectMemberInput = z.output<typeof AddProjectMemberInputSchema>;

/** A new column. `kind` says what a task in it means. */
export const ColumnInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name for the column.').max(60, 'Keep the name to 60 characters or fewer.'),
    kind: ColumnKindSchema,
  })
  .strict();
export type ColumnInput = z.output<typeof ColumnInputSchema>;

/** The version a client last saw. Required on every change to a column or board that is version-checked. */
const ExpectedVersionSchema = z.number().int().min(1, 'Reload and try again.');

/**
 * A column edit: any of the column's fields, at least one. `expectedVersion` is the column's version as the client last read it; a
 * different stored version refuses the change with a conflict, and nothing is written.
 */
export const ColumnUpdateInputSchema = z
  .object({
    expectedVersion: ExpectedVersionSchema,
    name: ColumnInputSchema.shape.name.optional(),
    kind: ColumnKindSchema.optional(),
  })
  .strict()
  .refine(patch => Object.keys(patch).some(key => key !== 'expectedVersion'), 'Change at least one field.');
export type ColumnUpdateInput = z.output<typeof ColumnUpdateInputSchema>;

/**
 * A column move: `beforeColumnId` places it before that column of the same board (null, or left out, puts it last). Version-checked
 * like an update.
 */
export const ColumnMoveInputSchema = z
  .object({
    expectedVersion: ExpectedVersionSchema,
    beforeColumnId: IdSchema.nullable().optional(),
  })
  .strict();
export type ColumnMoveInput = z.output<typeof ColumnMoveInputSchema>;

/** Deleting a column moves its tasks to another column of the same board first. Version-checked. */
export const DeleteColumnInputSchema = z
  .object({ expectedVersion: ExpectedVersionSchema, moveToColumnId: IdSchema })
  .strict();
export type DeleteColumnInput = z.output<typeof DeleteColumnInputSchema>;

/**
 * A board edit: any of the board's own fields, at least one. Version-checked like a column edit. Columns and tasks have their own
 * versions and are not checked here.
 */
export const BoardUpdateInputSchema = z
  .object({
    expectedVersion: ExpectedVersionSchema,
    name: BoardInputSchema.shape.name.optional(),
    description: z.string().trim().max(2000, 'Keep the description under 2000 characters.').optional(),
    deadline: DayInputSchema.nullable().optional(),
  })
  .strict()
  .refine(patch => Object.keys(patch).some(key => key !== 'expectedVersion'), 'Change at least one field.');
export type BoardUpdateInput = z.output<typeof BoardUpdateInputSchema>;

/** Deleting a board removes it with its columns, tasks and activity. Version-checked. */
export const BoardDeleteInputSchema = z.object({ expectedVersion: ExpectedVersionSchema }).strict();
export type BoardDeleteInput = z.output<typeof BoardDeleteInputSchema>;

/**
 * A new task. The fields are the ones the browser's task form has, and no others. `start` and `due` must be real days in order.
 */
export const TaskCreateInputSchema = z
  .object({
    columnId: IdSchema,
    title: TitleSchema,
    description: DescriptionSchema.default(''),
    priority: PrioritySchema.default('medium'),
    assigneeId: IdSchema.nullable().default(null),
    start: DayInputSchema.nullable().default(null),
    due: DayInputSchema.nullable().default(null),
  })
  .strict()
  .refine(v => datesInOrder(v.start, v.due), { message: DUE_BEFORE_START, path: ['due'] });
export type TaskCreateInput = z.output<typeof TaskCreateInputSchema>;

/**
 * A task edit: any of the fields, at least one. Moving a task sets `columnId`, and `beforeTaskId` places it above that task in
 * the column (null, or left out, puts it at the end). `archived` is the browser's archive flag. `expectedVersion` is the version of the
 * task the client last saw; it is required, and a different stored version refuses the change with a conflict.
 */
export const TaskUpdateInputSchema = z
  .object({
    expectedVersion: z.number().int().min(1, 'Reload the task and try again.'),
    title: TitleSchema.optional(),
    description: DescriptionSchema.optional(),
    priority: PrioritySchema.optional(),
    assigneeId: IdSchema.nullable().optional(),
    start: DayInputSchema.nullable().optional(),
    due: DayInputSchema.nullable().optional(),
    archived: z.boolean().optional(),
    columnId: IdSchema.optional(),
    beforeTaskId: IdSchema.nullable().optional(),
  })
  .strict()
  .refine(patch => Object.keys(patch).some(key => key !== 'expectedVersion'), 'Change at least one field.')
  .refine(v => datesInOrder(v.start, v.due), { message: DUE_BEFORE_START, path: ['due'] });
export type TaskUpdateInput = z.output<typeof TaskUpdateInputSchema>;

/** A comment on a task. Comments are written once; they are not edited here. */
export const CommentInputSchema = z.object({ body: CommentBodySchema }).strict();
export type CommentInput = z.output<typeof CommentInputSchema>;

/** A checklist item on a task. */
export const SubtaskInputSchema = z.object({ title: SubtaskTitleSchema }).strict();
export type SubtaskInput = z.output<typeof SubtaskInputSchema>;
