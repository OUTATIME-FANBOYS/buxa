import { describe, expect, it } from 'vitest';
import {
  activeSpans,
  cancelReasonOf,
  decideCancel,
  decideRestore,
  diffSeriesDays,
  findSeriesClash,
  MAX_CANCEL_REASON_LENGTH,
  MONDAY_TO_FRIDAY,
  normaliseWeekdays,
  occurrenceRefusalMessage,
  planSeries,
  seriesFieldsOutsideDetails,
} from './series';

const ms = (iso: string): number => Date.parse(iso);

describe('normaliseWeekdays', () => {
  it('sorts and de-duplicates the chosen days', () => {
    expect(normaliseWeekdays([5, 1, 5, 3])).toEqual({ ok: true, weekdays: [1, 3, 5] });
  });

  it('refuses an empty set, which is the rule: at least one day', () => {
    expect(normaliseWeekdays([])).toEqual({ ok: false, message: 'Choose at least one day of the week.' });
  });

  it('refuses a day outside Monday (1) to Sunday (7)', () => {
    expect(normaliseWeekdays([0, 2]).ok).toBe(false);
    expect(normaliseWeekdays([8]).ok).toBe(false);
    expect(normaliseWeekdays([2.5]).ok).toBe(false);
  });

  it('defaults to Monday to Friday', () => {
    expect(MONDAY_TO_FRIDAY).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('planSeries', () => {
  it('expands Monday to Friday over three weeks into 15 occurrences, each at the start and end clock times', () => {
    const plan = planSeries(
      { weekdays: MONDAY_TO_FRIDAY, startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-23T12:00' },
      'UTC',
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.series.occurrences).toHaveLength(15);
    expect(plan.series.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(ms(plan.series.occurrences[0].startsAt)).toBe(Date.UTC(2027, 3, 5, 9));
    expect(ms(plan.series.occurrences[0].endsAt)).toBe(Date.UTC(2027, 3, 5, 12));
    expect(ms(plan.series.seriesStartsAt)).toBe(Date.UTC(2027, 3, 5, 9));
    expect(ms(plan.series.seriesEndsAt)).toBe(Date.UTC(2027, 3, 23, 12));
  });

  it('keeps the camp clock across the time zone: 09:00 in Sydney is the previous evening in UTC', () => {
    const plan = planSeries(
      { weekdays: [1], startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-05T12:00' },
      'Australia/Sydney',
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(ms(plan.series.occurrences[0].startsAt)).toBe(Date.UTC(2027, 3, 4, 23));
  });

  it('gives one occurrence per chosen weekday, Sunday included', () => {
    const plan = planSeries({ weekdays: [7], startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-18T10:00' }, 'UTC');
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.series.occurrences.map(o => o.date)).toEqual(['2027-04-11', '2027-04-18']);
  });

  it('refuses a series with no day, a series that ends before it starts, and a series that ends when it starts', () => {
    expect(planSeries({ weekdays: [], startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-09T12:00' }, 'UTC')).toEqual(
      {
        ok: false,
        message: 'Choose at least one day of the week.',
      },
    );
    const reversed = planSeries(
      { weekdays: [1], startsLocal: '2027-04-09T09:00', endsLocal: '2027-04-05T12:00' },
      'UTC',
    );
    expect(reversed).toEqual({ ok: false, message: 'The series must end after it starts.' });
    const same = planSeries({ weekdays: [1], startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-05T09:00' }, 'UTC');
    expect(same.ok).toBe(false);
  });

  it('names the clock times when Starts and Ends have the same time on different days', () => {
    const plan = planSeries({ weekdays: [1], startsLocal: '2027-06-01T12:34', endsLocal: '2027-06-30T12:34' }, 'UTC');
    expect(plan).toEqual({
      ok: false,
      message: 'Starts and Ends have the same time. Each day runs from the Starts time to the Ends time.',
    });
  });

  it('refuses a series that has no day of the chosen weekdays in its range', () => {
    const plan = planSeries({ weekdays: [6], startsLocal: '2027-04-05T09:00', endsLocal: '2027-04-06T12:00' }, 'UTC');
    expect(plan.ok).toBe(false);
  });
});

describe('cancelling and restoring one day', () => {
  it('cancels an active day, and refuses a second cancel', () => {
    expect(decideCancel({ status: 'active' })).toEqual({ kind: 'cancel' });
    expect(decideCancel({ status: 'cancelled' })).toEqual({ kind: 'refuse', reason: 'already_cancelled' });
  });

  it('restores a cancelled day, and refuses to restore one that is not cancelled', () => {
    expect(decideRestore({ status: 'cancelled' })).toEqual({ kind: 'restore' });
    expect(decideRestore({ status: 'active' })).toEqual({ kind: 'refuse', reason: 'not_cancelled' });
  });

  it('needs a reason: blank is refused, and the text is trimmed', () => {
    expect(cancelReasonOf('   ')).toEqual({
      ok: false,
      message: 'Say why this day is cancelled, for example "Public holiday".',
    });
    expect(cancelReasonOf('  Public holiday  ')).toEqual({ ok: true, reason: 'Public holiday' });
  });

  it('caps the reason at the length the database stores', () => {
    expect(cancelReasonOf('x'.repeat(MAX_CANCEL_REASON_LENGTH)).ok).toBe(true);
    expect(cancelReasonOf('x'.repeat(MAX_CANCEL_REASON_LENGTH + 1)).ok).toBe(false);
  });

  it('has the refusal copy the screen shows', () => {
    expect(occurrenceRefusalMessage('already_cancelled')).toBe('This day is already cancelled.');
    expect(occurrenceRefusalMessage('not_cancelled')).toContain('not cancelled');
  });

  it('a cancelled day takes no part in overlap checks', () => {
    const days = [
      { startsAt: '2027-04-05T09:00:00Z', endsAt: '2027-04-05T12:00:00Z', status: 'cancelled' as const },
      { startsAt: '2027-04-06T09:00:00Z', endsAt: '2027-04-06T12:00:00Z', status: 'active' as const },
    ];
    expect(activeSpans(days)).toEqual([{ startsAt: '2027-04-06T09:00:00Z', endsAt: '2027-04-06T12:00:00Z' }]);
  });
});

describe('overlap across series', () => {
  const artCamp = {
    seriesId: 'art',
    spans: [{ startsAt: '2027-04-05T09:00:00Z', endsAt: '2027-04-05T12:00:00Z' }],
  };

  it('refuses a series whose active day overlaps a day of another series the child is in', () => {
    const candidate = [{ startsAt: '2027-04-05T10:30:00Z', endsAt: '2027-04-05T11:30:00Z' }];
    const clash = findSeriesClash(candidate, [artCamp]);
    expect(clash?.seriesId).toBe('art');
    expect(clash?.other.startsAt).toBe('2027-04-05T09:00:00Z');
  });

  it('lets a day that only touches another series through (12:00 end, 12:00 start)', () => {
    const candidate = [{ startsAt: '2027-04-05T12:00:00Z', endsAt: '2027-04-05T13:00:00Z' }];
    expect(findSeriesClash(candidate, [artCamp])).toBeNull();
  });

  it('reports the earliest clash, so the same clash is named every time', () => {
    const candidate = [
      { startsAt: '2027-04-06T10:00:00Z', endsAt: '2027-04-06T11:00:00Z' },
      { startsAt: '2027-04-05T10:00:00Z', endsAt: '2027-04-05T11:00:00Z' },
    ];
    const other = {
      seriesId: 'pottery',
      spans: [
        { startsAt: '2027-04-06T10:30:00Z', endsAt: '2027-04-06T11:30:00Z' },
        { startsAt: '2027-04-05T10:30:00Z', endsAt: '2027-04-05T11:30:00Z' },
      ],
    };
    const clash = findSeriesClash(candidate, [other]);
    expect(clash?.candidate.startsAt).toBe('2027-04-05T10:00:00Z');
  });

  it('finds no clash when the child is in no other series', () => {
    expect(findSeriesClash([{ startsAt: '2027-04-05T10:00:00Z', endsAt: '2027-04-05T11:00:00Z' }], [])).toBeNull();
  });
});

describe('diffSeriesDays: what an edit of the days adds and removes', () => {
  const day = (id: string, startsAt: string, status: 'active' | 'cancelled' = 'active') => ({
    id,
    startsAt,
    endsAt: '2027-07-05T02:00:00.000Z',
    status,
  });
  const existing = [
    day('mon-5', '2027-07-04T23:00:00.000Z'),
    day('mon-12', '2027-07-11T23:00:00.000Z'),
    day('mon-19', '2027-07-18T23:00:00.000Z'),
  ];
  const at = (startsAt: string, endsAt = '2027-07-05T02:00:00.000Z') => ({ startsAt, endsAt });

  it('keeps the days that still match, adds the new ones and removes the active days that drop out', () => {
    const planned = [at('2027-07-11T23:00:00.000Z'), at('2027-07-18T23:00:00.000Z'), at('2027-07-19T23:00:00.000Z')];

    const diff = diffSeriesDays(existing, planned);

    expect(diff.remove).toEqual(['mon-5']);
    expect(diff.add.map(d => d.startsAt)).toEqual(['2027-07-19T23:00:00.000Z']);
    expect(diff.removed.map(d => d.id)).toEqual(['mon-5']);
  });

  it('leaves a cancelled day alone, even when the new days do not include it', () => {
    const withCancelled = [...existing.slice(0, 2), day('tue-6', '2027-07-05T23:00:00.000Z', 'cancelled')];

    const diff = diffSeriesDays(withCancelled, [at('2027-07-11T23:00:00.000Z')]);

    expect(diff.remove).toEqual(['mon-5']);
    expect(diff.add).toEqual([]);
  });

  it('matches a day by its instant, so an equal time written another way is kept', () => {
    const same = [day('d', '2027-07-04T23:00:00.000Z')];

    expect(diffSeriesDays(same, [at('2027-07-05T09:00:00+10:00', '2027-07-05T12:00:00+10:00')])).toEqual({
      add: [],
      remove: [],
      removed: [],
    });
  });
});

describe('seriesFieldsOutsideDetails: what a teacher may not change on a series', () => {
  const saved = {
    ageRange: { minAge: 8, maxAge: 12 },
    capacity: 10,
    location: 'Pool',
    instructorIds: ['p1'],
    weekdays: [1, 3],
    startsLocal: '2027-07-05T09:00',
    endsLocal: '2027-07-19T12:00',
  };

  it('is empty when nothing a teacher may not change would change', () => {
    expect(seriesFieldsOutsideDetails(saved, { ...saved })).toEqual([]);
  });

  it('names each locked field that differs', () => {
    expect(
      seriesFieldsOutsideDetails(saved, { ...saved, capacity: 12, weekdays: [1], endsLocal: '2027-07-26T12:00' }),
    ).toEqual(['capacity', 'weekdays', 'endsLocal']);
  });
});
