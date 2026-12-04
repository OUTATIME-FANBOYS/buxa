import { describe, expect, it } from 'vitest';
import { bookingLabel, describeRule, violationLabel } from './labels';

describe('describeRule', () => {
  const name = () => 'Canoes';

  it('says each rule in plain words', () => {
    expect(describeRule({ kind: 'working-hours', maxHours: 10 }, name)).toBe('Up to 10 hours a day for each person.');
    expect(describeRule({ kind: 'rest-period', minHours: 8 }, name)).toBe(
      'At least 8 hours of rest between one booking and the next, for each person.',
    );
    expect(describeRule({ kind: 'opening-hours', subjectId: 'p', windows: [{ start: 0, end: 1 }] }, name)).toBe(
      'Canoes may be booked only inside its opening hours (1 window).',
    );
  });
});

describe('violationLabel', () => {
  it('says what a breach means for the person refused', () => {
    expect(
      violationLabel({ kind: 'rest-period', subjectId: 'p', bookingIds: ['b'], interval: { start: 0, end: 1 } }),
    ).toBe('This person would have less rest between bookings than the camp allows.');
  });
});

describe('bookingLabel', () => {
  it('names the person, the units and the time in the camp zone', () => {
    const label = bookingLabel(
      {
        quantity: 3,
        startsAt: '2026-12-02T22:00:00.000Z',
        endsAt: '2026-12-03T00:00:00.000Z',
        personName: 'Rosa Delgado',
      },
      'Australia/Sydney',
      '24h',
    );

    expect(label).toContain('Rosa Delgado, 3 units,');
    expect(label).toContain(' to ');
  });

  it('says Unassigned and singular units for one unit with no person', () => {
    const label = bookingLabel(
      { quantity: 1, startsAt: '2026-12-02T22:00:00.000Z', endsAt: '2026-12-03T00:00:00.000Z', personName: null },
      'Australia/Sydney',
      '24h',
    );

    expect(label.startsWith('Unassigned, 1 unit,')).toBe(true);
  });
});
