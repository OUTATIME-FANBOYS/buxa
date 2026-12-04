import { describe, expect, it } from 'vitest';
import { EMPTY_RULE_VALUES, ruleFormValues } from './ruleValues';
import { openingWindows } from './inputs';

const SYDNEY = 'Australia/Sydney';
const POOL = '6f1d8c2e-2b1a-4c3d-9e8f-123456789abc';

describe('ruleFormValues', () => {
  it('reads a working-hours rule back into the form', () => {
    expect(ruleFormValues({ kind: 'working-hours', maxHours: 9 }, SYDNEY)).toEqual({
      ...EMPTY_RULE_VALUES,
      kind: 'working-hours',
      maxHours: 9,
    });
  });

  it('reads opening windows back as the first and last day and the times of the first window', () => {
    const built = openingWindows({
      subjectId: POOL,
      firstDay: '2026-12-03',
      lastDay: '2026-12-05',
      opens: '08:00',
      closes: '18:00',
      timeZone: SYDNEY,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    const values = ruleFormValues({ kind: 'opening-hours', subjectId: POOL, windows: built.windows }, SYDNEY);

    expect(values).toMatchObject({
      kind: 'opening-hours',
      subjectId: POOL,
      firstDay: '2026-12-03',
      lastDay: '2026-12-05',
      opens: '08:00',
      closes: '18:00',
    });
  });
});
