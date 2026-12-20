import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SummaryInput, SummaryMove, SummaryTask } from './input';

/*
 * The summary may read task titles, columns, due dates and activity lines only (docs/agents/AI-AGENTS.md). These checks pin the
 * input type to exactly those fields, so a description, comment, subtask or child detail cannot be added without changing this test.
 */
describe('summary input type', () => {
  it('a task carries only its title, column, due day, finished flag and the day it entered its column', () => {
    expectTypeOf<keyof SummaryTask>().toEqualTypeOf<'title' | 'columnName' | 'dueOn' | 'done' | 'columnSince'>();
  });

  it('an activity line carries only the day, the task title and the column it moved to', () => {
    expectTypeOf<keyof SummaryMove>().toEqualTypeOf<'movedOn' | 'taskTitle' | 'toColumn'>();
  });

  it('the whole input is the project name, the camp day, the column names, the tasks and the moves', () => {
    expectTypeOf<keyof SummaryInput>().toEqualTypeOf<'projectName' | 'today' | 'columns' | 'tasks' | 'moves'>();
  });

  it('a column is its name alone', () => {
    expectTypeOf<SummaryInput['columns'][number]>().toEqualTypeOf<{ name: string }>();
  });

  it('a value built from the allowed fields has no other keys at run time', () => {
    const task: SummaryTask = { title: 'Book bus', columnName: 'To do', dueOn: null, done: false };
    expect(Object.keys(task).sort()).toEqual(['columnName', 'done', 'dueOn', 'title']);
  });
});
