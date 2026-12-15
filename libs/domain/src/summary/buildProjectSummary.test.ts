import { describe, expect, it } from 'vitest';
import {
  addSummaryDays,
  buildProjectSummary,
  formatSummaryDay,
  formatSummaryDayRange,
  SUMMARY_AGENT_KEY,
  type ProjectSummaryBody,
} from './buildProjectSummary';
import type { SummaryInput } from './input';

const TODAY = '2026-12-14';

const base = (overrides: Partial<SummaryInput> = {}): SummaryInput => ({
  projectName: 'Summer registration',
  today: TODAY,
  columns: [{ name: 'To do' }, { name: 'Doing' }, { name: 'Done' }],
  tasks: [],
  moves: [],
  ...overrides,
});

const section = (body: ProjectSummaryBody, key: string) => {
  const found = body.sections.find(s => s.key === key);
  if (!found) {
    throw new Error(`no ${key} section`);
  }

  return found;
};

describe('day helpers', () => {
  it('adds days across month and year ends', () => {
    expect(addSummaryDays('2026-12-14', -6)).toBe('2026-12-08');
    expect(addSummaryDays('2026-12-30', 6)).toBe('2027-01-05');
    expect(addSummaryDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('formats days in words, never as ISO', () => {
    expect(formatSummaryDay('2027-01-03')).toBe('3 Jan 2027');
    expect(formatSummaryDayRange('2027-01-03', '2027-02-27')).toBe('3 Jan – 27 Feb 2027');
    expect(formatSummaryDayRange('2026-12-30', '2027-01-05')).toBe('30 Dec 2026 – 5 Jan 2027');
  });
});

describe('buildProjectSummary: the windows', () => {
  it('covers the seven days ending today for moves and the seven days from today for due dates', () => {
    const body = buildProjectSummary(base());
    expect(body.periods).toEqual({ moved: '8 Dec – 14 Dec 2026', due: '14 Dec – 20 Dec 2026' });
  });

  it('marks the output as produced by the summary agent', () => {
    const body = buildProjectSummary(base());
    expect(body.producedBy).toEqual({ kind: 'agent', agentKey: SUMMARY_AGENT_KEY, name: 'Summary agent' });
    expect(body.projectName).toBe('Summer registration');
  });

  it('lists the sections in order: moved, blocked, due', () => {
    const body = buildProjectSummary(base());
    expect(body.sections.map(s => s.key)).toEqual(['moved', 'blocked', 'due']);
    expect(body.sections.map(s => s.heading)).toEqual(['What moved', 'What is blocked', 'What is due']);
  });
});

describe('buildProjectSummary: what moved', () => {
  it('lists moves in the last seven days, newest first, with the column and the day', () => {
    const body = buildProjectSummary(
      base({
        moves: [
          { movedOn: '2026-12-09', taskTitle: 'Order tents', toColumn: 'Doing' },
          { movedOn: '2026-12-14', taskTitle: 'Book bus', toColumn: 'Done' },
          { movedOn: '2026-12-12', taskTitle: 'Call school', toColumn: 'Doing' },
        ],
      }),
    );
    const moved = section(body, 'moved');
    expect(moved.status).toBe('listed');
    expect(moved.line).toBe('3 tasks moved column in the last 7 days.');
    expect(moved.items).toEqual([
      { title: 'Book bus', note: 'Moved to Done on 14 Dec 2026' },
      { title: 'Call school', note: 'Moved to Doing on 12 Dec 2026' },
      { title: 'Order tents', note: 'Moved to Doing on 9 Dec 2026' },
    ]);
  });

  it('drops moves older than the window and moves dated after today', () => {
    const body = buildProjectSummary(
      base({
        moves: [
          { movedOn: '2026-12-07', taskTitle: 'Too old', toColumn: 'Done' },
          { movedOn: '2026-12-15', taskTitle: 'In the future', toColumn: 'Done' },
          { movedOn: '2026-12-08', taskTitle: 'First day of window', toColumn: 'Done' },
        ],
      }),
    );
    expect(section(body, 'moved').items.map(i => i.title)).toEqual(['First day of window']);
  });

  it('says so when nothing moved', () => {
    const moved = section(buildProjectSummary(base()), 'moved');
    expect(moved.status).toBe('empty');
    expect(moved.items).toEqual([]);
    expect(moved.line).toBe('Nothing moved in the last 7 days.');
  });

  it('uses the singular for one move', () => {
    const moved = section(
      buildProjectSummary(base({ moves: [{ movedOn: '2026-12-13', taskTitle: 'Only', toColumn: 'Done' }] })),
      'moved',
    );
    expect(moved.line).toBe('1 task moved column in the last 7 days.');
  });
});

describe('buildProjectSummary: what is blocked', () => {
  it('lists open tasks in a column named Blocked, in any letter case', () => {
    const body = buildProjectSummary(
      base({
        columns: [{ name: 'To do' }, { name: ' blocked ' }],
        tasks: [
          { title: 'Waiting on quotes', columnName: ' blocked ', dueOn: null, done: false },
          { title: 'Plain task', columnName: 'To do', dueOn: null, done: false },
        ],
      }),
    );
    const blocked = section(body, 'blocked');
    expect(blocked.status).toBe('listed');
    expect(blocked.line).toBe('1 task in blocked.');
    expect(blocked.items).toEqual([{ title: 'Waiting on quotes', note: 'In blocked' }]);
  });

  it('treats a column named BLOCKED the same way', () => {
    const body = buildProjectSummary(
      base({
        columns: [{ name: 'BLOCKED' }],
        tasks: [{ title: 'Stuck', columnName: 'BLOCKED', dueOn: null, done: false }],
      }),
    );
    expect(section(body, 'blocked').items).toEqual([{ title: 'Stuck', note: 'In BLOCKED' }]);
  });

  it('never lists a finished task as blocked', () => {
    const body = buildProjectSummary(
      base({
        columns: [{ name: 'Blocked' }],
        tasks: [{ title: 'Was stuck', columnName: 'Blocked', dueOn: null, done: true }],
      }),
    );
    const blocked = section(body, 'blocked');
    expect(blocked.status).toBe('empty');
    expect(blocked.line).toBe('Nothing is blocked right now.');
  });

  it('says the project has no blocked marker, and guesses nothing, when no column is named Blocked', () => {
    const body = buildProjectSummary(
      base({
        tasks: [{ title: 'Looks stuck', columnName: 'Doing', dueOn: null, done: false }],
      }),
    );
    const blocked = section(body, 'blocked');
    expect(blocked.status).toBe('no-marker');
    expect(blocked.items).toEqual([]);
    expect(blocked.line).toBe('This project has no Blocked column, so no task is shown as blocked.');
  });

  it('says nothing is blocked when the marker exists and no task is in it', () => {
    const blocked = section(buildProjectSummary(base({ columns: [{ name: 'Blocked' }] })), 'blocked');
    expect(blocked.status).toBe('empty');
    expect(blocked.line).toBe('Nothing is blocked right now.');
  });
});

describe('buildProjectSummary: what is due', () => {
  it('lists open tasks due in the seven days from today, earliest first', () => {
    const body = buildProjectSummary(
      base({
        tasks: [
          { title: 'Late one', columnName: 'Doing', dueOn: '2026-12-20', done: false },
          { title: 'Today', columnName: 'To do', dueOn: '2026-12-14', done: false },
          { title: 'Next Tuesday', columnName: 'Doing', dueOn: '2026-12-15', done: false },
        ],
      }),
    );
    const due = section(body, 'due');
    expect(due.status).toBe('listed');
    expect(due.line).toBe('3 tasks due in the next 7 days.');
    expect(due.items).toEqual([
      { title: 'Today', note: 'Due 14 Dec 2026, in To do' },
      { title: 'Next Tuesday', note: 'Due 15 Dec 2026, in Doing' },
      { title: 'Late one', note: 'Due 20 Dec 2026, in Doing' },
    ]);
  });

  it('leaves out tasks due outside the window, tasks with no due day, and finished tasks', () => {
    const body = buildProjectSummary(
      base({
        tasks: [
          { title: 'Overdue', columnName: 'Doing', dueOn: '2026-12-13', done: false },
          { title: 'Day after window', columnName: 'Doing', dueOn: '2026-12-21', done: false },
          { title: 'No date', columnName: 'Doing', dueOn: null, done: false },
          { title: 'Finished', columnName: 'Done', dueOn: '2026-12-16', done: true },
        ],
      }),
    );
    expect(section(body, 'due').items).toEqual([]);
  });

  it('says nothing is due when the window is empty', () => {
    const due = section(buildProjectSummary(base()), 'due');
    expect(due.status).toBe('empty');
    expect(due.line).toBe('Nothing is due in the next 7 days.');
  });

  it('uses the singular for one due task', () => {
    const due = section(
      buildProjectSummary(base({ tasks: [{ title: 'Solo', columnName: 'To do', dueOn: '2026-12-14', done: false }] })),
      'due',
    );
    expect(due.line).toBe('1 task due in the next 7 days.');
  });
});
