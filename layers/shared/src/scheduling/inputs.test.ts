import { describe, expect, it } from 'vitest';
import { bookingFormInput, openingWindows, resourceFormInput, ruleFormInput } from './inputs';

const SYDNEY = 'Australia/Sydney';
const POOL = '6f1d8c2e-2b1a-4c3d-9e8f-123456789abc';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) {
    data.set(name, value);
  }

  return data;
}

describe('bookingFormInput', () => {
  it('turns camp wall-clock times into instants and passes the quantity as a number', () => {
    const parsed = bookingFormInput(
      form({
        poolId: POOL,
        quantity: '3',
        startsAt: '2026-12-03T09:00',
        endsAt: '2026-12-03T11:00',
        personId: '',
        reason: '',
      }),
      SYDNEY,
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toEqual({
        poolId: POOL,
        quantity: 3,
        startsAt: '2026-12-02T22:00:00.000Z',
        endsAt: '2026-12-03T00:00:00.000Z',
      });
    }
  });

  it('reports a start that does not exist on the camp clocks against the start field', () => {
    const parsed = bookingFormInput(
      form({ poolId: POOL, quantity: '1', startsAt: '2026-10-04T02:30', endsAt: '2026-10-04T04:00' }),
      SYDNEY,
    );

    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.state.status === 'error') {
      expect(parsed.state.fieldErrors).toHaveProperty('startsAt');
    }
  });

  it('reports an end before the start against the end field', () => {
    const parsed = bookingFormInput(
      form({ poolId: POOL, quantity: '1', startsAt: '2026-12-03T11:00', endsAt: '2026-12-03T09:00' }),
      SYDNEY,
    );

    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.state.status === 'error') {
      expect(parsed.state.fieldErrors).toEqual({ endsAt: 'The end must be after the start.' });
    }
  });

  it('reports a blank or zero quantity as too small', () => {
    const parsed = bookingFormInput(
      form({ poolId: POOL, quantity: '', startsAt: '2026-12-03T09:00', endsAt: '2026-12-03T11:00' }),
      SYDNEY,
    );

    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.state.status === 'error') {
      expect(parsed.state.fieldErrors).toEqual({ quantity: 'Book at least one unit.' });
    }
  });
});

describe('resourceFormInput', () => {
  it('reads a name, a whole number of units and optional notes', () => {
    const parsed = resourceFormInput(form({ name: ' Canoes ', units: '12', notes: '' }));

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toEqual({ name: 'Canoes', units: 12 });
    }
  });

  it('reports a blank name and a missing unit count against their fields', () => {
    const parsed = resourceFormInput(form({ name: '', units: '' }));

    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.state.status === 'error') {
      expect(parsed.state.fieldErrors).toEqual({ name: 'Enter a name.', units: 'A resource holds at least one unit.' });
    }
  });
});

describe('openingWindows', () => {
  it('makes one window per day from the opening to the closing time', () => {
    const result = openingWindows({
      subjectId: POOL,
      firstDay: '2026-12-03',
      lastDay: '2026-12-04',
      opens: '08:00',
      closes: '18:00',
      timeZone: SYDNEY,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.windows).toHaveLength(2);
      expect(new Date(result.windows[0].end).toISOString()).toBe('2026-12-03T07:00:00.000Z');
      expect(result.windows[0].end - result.windows[0].start).toBe(10 * 3_600_000);
    }
  });

  it('closes the next day when the closing time is not after the opening one', () => {
    const result = openingWindows({
      subjectId: POOL,
      firstDay: '2026-12-03',
      lastDay: '2026-12-03',
      opens: '18:00',
      closes: '02:00',
      timeZone: SYDNEY,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.windows[0].end - result.windows[0].start).toBe(8 * 3_600_000);
    }
  });

  it('refuses a last day before the first day', () => {
    const result = openingWindows({
      subjectId: POOL,
      firstDay: '2026-12-04',
      lastDay: '2026-12-03',
      opens: '08:00',
      closes: '18:00',
      timeZone: SYDNEY,
    });

    expect(result).toEqual({ ok: false, fieldErrors: { lastDay: 'The last day must be on or after the first day.' } });
  });

  it('keeps one rule to 366 days, so it cannot store thousands of windows', () => {
    const result = openingWindows({
      subjectId: POOL,
      firstDay: '2026-01-01',
      lastDay: '2028-01-01',
      opens: '08:00',
      closes: '18:00',
      timeZone: SYDNEY,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors).toEqual({ lastDay: 'Keep the dates to 366 days or fewer.' });
    }
  });

  it('reports a bad time against the time field', () => {
    const result = openingWindows({
      subjectId: POOL,
      firstDay: '2026-12-03',
      lastDay: '2026-12-03',
      opens: '8am',
      closes: '18:00',
      timeZone: SYDNEY,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors).toEqual({ opens: 'Use a time like 08:00.' });
    }
  });
});

describe('ruleFormInput', () => {
  it('reads working hours and rest per person', () => {
    expect(ruleFormInput(form({ kind: 'working-hours', maxHours: '10' }), SYDNEY)).toMatchObject({
      ok: true,
      data: { kind: 'working-hours', maxHours: 10 },
    });
    expect(ruleFormInput(form({ kind: 'rest-period', minHours: '8' }), SYDNEY)).toMatchObject({
      ok: true,
      data: { kind: 'rest-period', minHours: 8 },
    });
  });

  it('builds the opening windows for an opening-hours rule', () => {
    const parsed = ruleFormInput(
      form({
        kind: 'opening-hours',
        subjectId: POOL,
        firstDay: '2026-12-03',
        lastDay: '2026-12-03',
        opens: '08:00',
        closes: '18:00',
      }),
      SYDNEY,
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.data.kind === 'opening-hours') {
      expect(parsed.data.subjectId).toBe(POOL);
      expect(parsed.data.windows).toHaveLength(1);
    }
  });

  it('refuses an unknown kind with a message against the kind field', () => {
    const parsed = ruleFormInput(form({ kind: 'lunch-breaks' }), SYDNEY);

    expect(parsed.ok).toBe(false);
    if (!parsed.ok && parsed.state.status === 'error') {
      expect(parsed.state.fieldErrors).toEqual({ kind: 'Choose a kind of rule.' });
    }
  });
});
