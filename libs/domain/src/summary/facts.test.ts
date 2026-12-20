import { describe, expect, it } from 'vitest';
import { computeSummaryFacts, daysBetween, type SummaryInput } from './index';

const today = '2026-12-15';

function input(overrides: Partial<SummaryInput> = {}): SummaryInput {
  return {
    projectName: 'Summer 2027 Registration',
    today,
    columns: [{ name: 'To Do' }, { name: 'In Progress' }, { name: 'Done' }],
    tasks: [],
    moves: [],
    ...overrides,
  };
}

const fact = (facts: ReturnType<typeof computeSummaryFacts>, key: string) => facts.find(f => f.key === key)!;

describe('daysBetween', () => {
  it('counts whole calendar days, across a month end, and is negative backwards', () => {
    expect(daysBetween('2026-12-10', '2026-12-15')).toBe(5);
    expect(daysBetween('2026-11-28', '2026-12-02')).toBe(4);
    expect(daysBetween('2026-12-15', '2026-12-10')).toBe(-5);
  });
});

describe('computeSummaryFacts', () => {
  it('always returns the five facts in a fixed order', () => {
    expect(computeSummaryFacts(input()).map(f => f.key)).toEqual([
      'overdue',
      'completion-this-week',
      'completion-last-week',
      'days-in-column',
      'moves',
    ]);
  });

  it('counts open tasks due before today as overdue, earliest due first, and never counts finished ones', () => {
    const facts = computeSummaryFacts(
      input({
        tasks: [
          { title: 'Late A', columnName: 'To Do', dueOn: '2026-12-12', done: false },
          { title: 'Late B', columnName: 'In Progress', dueOn: '2026-12-10', done: false },
          { title: 'Finished late', columnName: 'Done', dueOn: '2026-12-01', done: true },
          { title: 'Due today', columnName: 'To Do', dueOn: today, done: false },
        ],
      }),
    );
    const overdue = fact(facts, 'overdue');

    expect(overdue.value).toBe('2 tasks overdue');
    expect(overdue.tasks.map(t => t.title)).toEqual(['Late B', 'Late A']);
    expect(overdue.tasks[0].detail).toBe('due 10 Dec 2026, in In Progress');
  });

  it('reports completion for this week and last week over the tasks due in each window', () => {
    // This week runs 9 to 15 Dec; last week runs 2 to 8 Dec.
    const facts = computeSummaryFacts(
      input({
        tasks: [
          { title: 'Week one', columnName: 'Done', dueOn: '2026-12-09', done: true },
          { title: 'Week two', columnName: 'To Do', dueOn: '2026-12-14', done: false },
          { title: 'Week three', columnName: 'Done', dueOn: '2026-12-15', done: true },
          { title: 'Last week done', columnName: 'Done', dueOn: '2026-12-08', done: true },
          { title: 'Last week open', columnName: 'To Do', dueOn: '2026-12-02', done: false },
          { title: 'Too old', columnName: 'Done', dueOn: '2026-11-30', done: true },
        ],
      }),
    );

    expect(fact(facts, 'completion-this-week').value).toBe('2 of 3 done (67%)');
    expect(fact(facts, 'completion-last-week').value).toBe('1 of 2 done (50%)');
    expect(fact(facts, 'completion-this-week').tasks.map(t => t.title)).toEqual(['Week one', 'Week two', 'Week three']);
  });

  it('says no tasks were due, instead of 0%, when a window has none', () => {
    const facts = computeSummaryFacts(input());

    expect(fact(facts, 'completion-this-week').value).toBe('No tasks were due');
    expect(fact(facts, 'completion-last-week').value).toBe('No tasks were due');
  });

  it('measures days in the current column for open tasks, longest first, and leaves out tasks with no known start', () => {
    const facts = computeSummaryFacts(
      input({
        tasks: [
          { title: 'Short', columnName: 'To Do', dueOn: null, done: false, columnSince: '2026-12-14' },
          { title: 'Long', columnName: 'In Progress', dueOn: null, done: false, columnSince: '2026-12-01' },
          { title: 'Finished', columnName: 'Done', dueOn: null, done: true, columnSince: '2026-11-01' },
          { title: 'Unknown', columnName: 'To Do', dueOn: null, done: false },
        ],
      }),
    );
    const days = fact(facts, 'days-in-column');

    expect(days.value).toBe('Longest: 14 days in In Progress');
    expect(days.tasks.map(t => t.title)).toEqual(['Long', 'Short']);
    expect(days.tasks[1].detail).toBe('1 day in To Do');
  });

  it('counts every move in the activity window and lists each one', () => {
    const facts = computeSummaryFacts(
      input({
        moves: [
          { movedOn: '2026-12-15', taskTitle: 'Attendance Test', toColumn: 'To Do' },
          { movedOn: '2026-12-09', taskTitle: 'Publish the opening date', toColumn: 'To Do' },
        ],
      }),
    );
    const moves = fact(facts, 'moves');

    expect(moves.value).toBe('2 moves');
    expect(moves.tasks[1]).toEqual({ title: 'Publish the opening date', detail: 'to To Do on 9 Dec 2026' });
  });

  it('lists at most ten tasks as evidence, and keeps the full count for the value and the total', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => ({
      title: `Late task ${i}`,
      columnName: 'To Do',
      dueOn: '2026-12-01',
      done: false,
    }));
    const overdue = fact(computeSummaryFacts(input({ tasks })), 'overdue');

    expect(overdue.value).toBe('12 tasks overdue');
    expect(overdue.total).toBe(12);
    expect(overdue.tasks).toHaveLength(10);
  });

  it('never includes a field that is not a title, a column, a day or an activity line', () => {
    const facts = computeSummaryFacts(
      input({
        tasks: [{ title: 'Pack the lunch list', columnName: 'To Do', dueOn: today, done: false, columnSince: today }],
      }),
    );
    const keys = facts.flatMap(f => f.tasks.flatMap(t => Object.keys(t)));

    expect([...new Set(keys)].sort()).toEqual(['detail', 'title']);
  });
});
