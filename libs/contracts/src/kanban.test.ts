import { describe, expect, it } from 'vitest';
import {
  BoardInputSchema,
  BoardUpdateInputSchema,
  ColumnMoveInputSchema,
  ColumnUpdateInputSchema,
  CommentInputSchema,
  DUE_BEFORE_START,
  SubtaskInputSchema,
  TaskCreateInputSchema,
  TaskUpdateInputSchema,
  datesInOrder,
  isRealDay,
} from './kanban';

const columnId = '3f2b6c1e-8d4a-4c2b-9a1e-5b7d9e0f1a2b';
const base = { columnId, title: 'Book the bus' };

describe('TaskCreateInputSchema', () => {
  it('fills the defaults: no description, medium priority, no assignee, no dates', () => {
    expect(TaskCreateInputSchema.parse(base)).toEqual({
      columnId,
      title: 'Book the bus',
      description: '',
      priority: 'medium',
      assigneeId: null,
      start: null,
      due: null,
    });
  });

  it('refuses any field the spec does not allow (strict: a child’s name, a contact, a medical note)', () => {
    for (const extra of [
      'childName',
      'guardianName',
      'guardianEmail',
      'phone',
      'medicalNotes',
      'allergies',
      'dateOfBirth',
    ]) {
      expect(TaskCreateInputSchema.safeParse({ ...base, [extra]: 'x' }).success, extra).toBe(false);
    }
  });

  it('trims the title and refuses a blank one', () => {
    expect(TaskCreateInputSchema.parse({ ...base, title: '  Bus  ' }).title).toBe('Bus');
    expect(TaskCreateInputSchema.safeParse({ ...base, title: '   ' }).success).toBe(false);
  });

  it('refuses a due date before the start date', () => {
    const result = TaskCreateInputSchema.safeParse({ ...base, start: '2027-07-10', due: '2027-07-01' });
    expect(result.success).toBe(false);
    expect(result.success ? '' : result.error.issues[0].message).toBe(DUE_BEFORE_START);
  });

  it('refuses a column that is not a UUID, and a priority outside the four', () => {
    expect(TaskCreateInputSchema.safeParse({ ...base, columnId: 'not-a-uuid' }).success).toBe(false);
    expect(TaskCreateInputSchema.safeParse({ ...base, priority: 'urgent' }).success).toBe(false);
  });
});

describe('TaskUpdateInputSchema', () => {
  it('needs the version the client last saw, and at least one field besides it', () => {
    expect(TaskUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(TaskUpdateInputSchema.safeParse({ title: 'x' }).success).toBe(false);
    expect(TaskUpdateInputSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(TaskUpdateInputSchema.safeParse({ expectedVersion: 0, title: 'x' }).success).toBe(false);
  });

  it('accepts a move with beforeTaskId, and null to put a task at the end', () => {
    expect(TaskUpdateInputSchema.safeParse({ expectedVersion: 1, columnId, beforeTaskId: null }).success).toBe(true);
    expect(TaskUpdateInputSchema.safeParse({ expectedVersion: 1, beforeTaskId: columnId }).success).toBe(true);
  });

  it('refuses an unlisted field', () => {
    expect(TaskUpdateInputSchema.safeParse({ expectedVersion: 1, title: 'x', childName: 'Sam' }).success).toBe(false);
  });
});

describe('board, column, comment and subtask inputs', () => {
  it('gives a board an empty description and no deadline by default', () => {
    expect(BoardInputSchema.parse({ name: 'Summer 2027' })).toEqual({
      name: 'Summer 2027',
      description: '',
      deadline: null,
    });
  });

  it('takes the picked members as ids, and refuses one that is not an id', () => {
    const member = '00000000-0000-4000-8000-000000000001';
    expect(BoardInputSchema.parse({ name: 'Staffed', memberIds: [member] }).memberIds).toEqual([member]);
    expect(() => BoardInputSchema.parse({ name: 'Staffed', memberIds: ['ana'] })).toThrow();
  });

  it('refuses a board deadline that is not a real day', () => {
    expect(BoardInputSchema.safeParse({ name: 'Summer', deadline: '2027-02-30' }).success).toBe(false);
  });

  it('needs at least one field to change a column', () => {
    expect(ColumnUpdateInputSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(ColumnUpdateInputSchema.safeParse({ kind: 'done' }).success).toBe(false);
    expect(ColumnUpdateInputSchema.safeParse({ expectedVersion: 1, kind: 'done' }).success).toBe(true);
    expect(ColumnUpdateInputSchema.safeParse({ expectedVersion: 0, kind: 'done' }).success).toBe(false);
    expect(ColumnMoveInputSchema.safeParse({ expectedVersion: 2, beforeColumnId: null }).success).toBe(true);
  });

  it('keeps a board edit to the fields it is allowed, and leaves an omitted description or deadline alone', () => {
    expect(BoardUpdateInputSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    const renamed = BoardUpdateInputSchema.parse({ expectedVersion: 1, name: 'Summer 2027' });
    expect(renamed).toEqual({ expectedVersion: 1, name: 'Summer 2027' });
    expect(BoardUpdateInputSchema.parse({ expectedVersion: 1, deadline: null })).toEqual({
      expectedVersion: 1,
      deadline: null,
    });
  });

  it('keeps comments and subtasks to their length limits', () => {
    expect(CommentInputSchema.safeParse({ body: '' }).success).toBe(false);
    expect(CommentInputSchema.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
    expect(SubtaskInputSchema.safeParse({ title: 'Call the operator' }).success).toBe(true);
    expect(SubtaskInputSchema.safeParse({ title: 'Call', done: true }).success).toBe(false);
  });
});

describe('day helpers', () => {
  it('accepts a real day and refuses one that does not exist or is not YYYY-MM-DD', () => {
    expect(isRealDay('2028-02-29')).toBe(true);
    expect(isRealDay('2027-02-29')).toBe(false);
    expect(isRealDay('27-07-05')).toBe(false);
  });

  it('treats a missing start or due as in order', () => {
    expect(datesInOrder(null, '2027-07-01')).toBe(true);
    expect(datesInOrder('2027-07-02', '2027-07-01')).toBe(false);
  });
});
