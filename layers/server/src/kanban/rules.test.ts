import { describe, expect, it } from 'vitest';
import { completedAtFor, describeTaskChanges, positionFor, type TaskFields } from './rules';

const now = '2027-07-05T09:00:00.000Z';
const base: TaskFields = {
  title: 'Book the bus',
  description: '',
  priority: 'medium',
  assigneeId: null,
  start: null,
  due: null,
  archived: false,
  columnId: 'todo',
  columnName: 'To Do',
};

describe('positionFor', () => {
  it('puts a task at the end of an empty column at position 1', () => {
    expect(positionFor([], null)).toBe(1);
  });

  it('puts a task after the last one at the end', () => {
    expect(
      positionFor(
        [
          { id: 'a', position: 1 },
          { id: 'b', position: 2.5 },
        ],
        null,
      ),
    ).toBe(3.5);
  });

  it('puts a task halfway between the one before and the one it goes before', () => {
    const siblings = [
      { id: 'a', position: 1 },
      { id: 'b', position: 2 },
    ];
    expect(positionFor(siblings, 'b')).toBe(1.5);
  });

  it('puts a task first, before the first task, one place ahead of it', () => {
    expect(positionFor([{ id: 'a', position: 4 }], 'a')).toBe(3);
  });

  it('reports a task that is not a sibling, so the caller can refuse it', () => {
    expect(positionFor([{ id: 'a', position: 1 }], 'missing')).toBeUndefined();
  });

  it('ignores the order the siblings arrive in', () => {
    const siblings = [
      { id: 'c', position: 3 },
      { id: 'a', position: 1 },
      { id: 'b', position: 2 },
    ];
    expect(positionFor(siblings, 'c')).toBe(2.5);
  });
});

describe('completedAtFor', () => {
  it('clears completedAt outside a done column', () => {
    expect(completedAtFor('active', now, now)).toBeNull();
    expect(completedAtFor('open', null, now)).toBeNull();
  });

  it('sets completedAt when a task enters a done column', () => {
    expect(completedAtFor('done', null, now)).toBe(now);
  });

  it('keeps the first completedAt while a task stays done', () => {
    expect(completedAtFor('done', '2027-07-01T00:00:00.000Z', now)).toBe('2027-07-01T00:00:00.000Z');
  });
});

describe('describeTaskChanges', () => {
  it('writes nothing when no field changed', () => {
    expect(describeTaskChanges(base, { ...base }, false)).toEqual([]);
  });

  it('writes one line per field that changed', () => {
    const after = { ...base, title: 'Book the coach', priority: 'high' as const, due: '2027-07-05' };

    expect(describeTaskChanges(base, after, false)).toEqual([
      { verb: 'renamed', detail: 'from “Book the bus”' },
      { verb: 'set the priority of', detail: 'high' },
      { verb: 'changed the dates of', detail: '' },
    ]);
  });

  it('names the column a task moved to, and not a reorder', () => {
    const moved = { ...base, columnId: 'done', columnName: 'Done' };

    expect(describeTaskChanges(base, moved, true)).toEqual([{ verb: 'moved', detail: 'to Done' }]);
  });

  it('logs a reorder inside one column', () => {
    expect(describeTaskChanges(base, base, true)).toEqual([{ verb: 'reordered', detail: '' }]);
  });

  it('never logs the text of a comment or a description', () => {
    const after = { ...base, description: 'Mentions Sam Smith' };
    const lines = describeTaskChanges(base, after, false);

    expect(lines).toEqual([{ verb: 'edited the description of', detail: '' }]);
  });
});
