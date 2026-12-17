import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import type { Board, Task } from '@buxa/contracts';
import { summarizeTasks, visibleTasksFor } from '../visibleTasks';

const TODAY = '2027-01-10';
const board = (id: string, name = `Board ${id}`): Board => ({
  id,
  version: 1,
  name,
  description: '',
  deadline: null,
  createdAt: '2027-01-01T00:00:00Z',
  columns: [],
});
const task = (over: Partial<Task> & { id: string; boardId: string }): Task => ({
  version: 1,
  columnId: 'c1',
  title: `Title ${over.id}`,
  description: '',
  priority: 'medium',
  assigneeId: null,
  start: null,
  due: null,
  archived: false,
  completedAt: null,
  createdAt: '2027-01-01T00:00:00Z',
  createdBy: null,
  subtasks: [],
  comments: [],
  mentionsCamper: false,
  childTextHidden: false,
  childMentions: [],
  ...over,
});
const actor = (role: Role, instructor = false): Actor => ({ userId: 'me', orgId: 'o1', role, instructor });
/** An instructor the camp has given projects.read: the instructor view with board access, and no child details. */
const instructorWithBoards: Actor = { ...actor('viewer', true), options: ['projects.read'] };

const BOARDS = [board('b1'), board('b2')];
const TASKS: Task[] = [
  task({ id: 'overdue', boardId: 'b1', due: '2027-01-09', assigneeId: 'x' }),
  task({ id: 'soon', boardId: 'b1', due: '2027-01-12' }),
  task({ id: 'later', boardId: 'b2', due: '2027-03-01' }),
  task({ id: 'done', boardId: 'b1', due: '2027-01-01', completedAt: '2027-01-02T00:00:00Z' }),
  task({ id: 'archived', boardId: 'b1', archived: true }),
  task({ id: 'off-board', boardId: 'b9' }),
  task({
    id: 'camper',
    boardId: 'b1',
    title: 'Ava allergy plan',
    childTextHidden: false,
    childMentions: [{ personId: 'p1', name: 'Ava' }],
    due: '2027-01-11',
    assigneeId: 'x',
  }),
];
/** The same task as presentTask gives it to a viewer without child details: text replaced, mentions withheld. */
const CAMPER_HIDDEN = task({
  id: 'camper',
  boardId: 'b1',
  title: 'Task that mentions a camper',
  childTextHidden: true,
  due: '2027-01-11',
  assigneeId: 'x',
});

describe('visibleTasksFor (the one task filter for home screens)', () => {
  it.each<[string, Actor, string[]]>([
    ['staff sees every open task on member boards', actor('staff'), ['overdue', 'soon', 'later', 'camper']],
    ['viewer with tasks:read sees the open tasks too', actor('viewer'), ['overdue', 'soon', 'later', 'camper']],
  ])('%s', (_name, who, ids) => {
    const visible = visibleTasksFor(who, BOARDS, TASKS, TODAY);
    expect(visible.map(t => t.id).sort()).toEqual([...ids].sort());
  });

  it('drops done, archived and off-board tasks', () => {
    const ids = visibleTasksFor(actor('admin'), BOARDS, TASKS, TODAY).map(t => t.id);
    expect(ids).not.toContain('done');
    expect(ids).not.toContain('archived');
    expect(ids).not.toContain('off-board');
  });

  it('redacts a child-related task for a viewer without child details, and never returns its title', () => {
    const hiddenSet = visibleTasksFor(instructorWithBoards, BOARDS, [...TASKS.slice(0, 6), CAMPER_HIDDEN], TODAY);
    const restricted = hiddenSet.find(t => t.id === 'camper');
    expect(restricted).toMatchObject({
      restricted: true,
      title: null,
      assigneeId: 'x',
      due: '2027-01-11',
      dueSoon: true,
    });
    const wire = JSON.stringify(hiddenSet);
    expect(wire).not.toContain('Ava');
    expect(wire).not.toContain('Task that mentions');
  });

  it('keeps the title of a child-related task for a staff member with child details', () => {
    const shown = visibleTasksFor(actor('staff'), BOARDS, TASKS, TODAY).find(t => t.id === 'camper');
    expect(shown).toMatchObject({ restricted: false, title: 'Ava allergy plan' });
  });

  it('returns nothing for an instructor without projects.read (no tasks:read in the instructor view)', () => {
    expect(visibleTasksFor(actor('viewer', true), BOARDS, TASKS, TODAY)).toEqual([]);
  });

  it('marks overdue and due-soon from the camp day given', () => {
    const byId = Object.fromEntries(visibleTasksFor(actor('staff'), BOARDS, TASKS, TODAY).map(t => [t.id, t]));
    expect(byId.overdue).toMatchObject({ overdue: true, dueSoon: false });
    expect(byId.soon).toMatchObject({ overdue: false, dueSoon: true });
    expect(byId.later).toMatchObject({ overdue: false, dueSoon: false });
  });
});

describe('summarizeTasks (counts equal the rows they link to)', () => {
  it('counts from the same visible set and caps the rows in card order', () => {
    const visible = visibleTasksFor(actor('staff'), BOARDS, TASKS, TODAY);
    const summary = summarizeTasks(visible, 2);
    expect(summary).toMatchObject({ open: 4, overdue: 1, dueSoon: 2 });
    expect(summary.rows.map(r => r.id)).toEqual(['overdue', 'camper']);
  });
});
