import { describe, expect, it } from 'vitest';
import {
  datesError,
  DUE_BEFORE_START,
  newTaskErrors,
  PROJECT_REQUIRED,
  titleError,
  TITLE_REQUIRED,
  TITLE_TOO_LONG,
} from '../taskValidation';

describe('task validation', () => {
  it('requires a title and caps its length', () => {
    expect(titleError('  ')).toBe(TITLE_REQUIRED);
    expect(titleError('x'.repeat(141))).toBe(TITLE_TOO_LONG);
    expect(titleError('x'.repeat(140))).toBeUndefined();
  });
  it('rejects a due date before the start date only when both are set', () => {
    expect(datesError('2026-02-02', '2026-02-01')).toBe(DUE_BEFORE_START);
    expect(datesError('2026-02-01', '2026-02-01')).toBeUndefined();
    expect(datesError('', '2026-02-01')).toBeUndefined();
    expect(datesError('2026-02-01', '')).toBeUndefined();
  });
});

describe('newTaskErrors', () => {
  it('is empty when the title, dates and project are all fine', () => {
    expect(newTaskErrors({ title: 'Plan', start: '2026-05-01', due: '2026-05-02', hasProject: true })).toEqual({
      title: undefined,
      due: undefined,
      project: undefined,
    });
  });

  it('reports every field at once, so the form can show them together', () => {
    expect(newTaskErrors({ title: ' ', start: '2026-05-03', due: '2026-05-01', hasProject: false })).toEqual({
      title: TITLE_REQUIRED,
      due: DUE_BEFORE_START,
      project: PROJECT_REQUIRED,
    });
  });
});
