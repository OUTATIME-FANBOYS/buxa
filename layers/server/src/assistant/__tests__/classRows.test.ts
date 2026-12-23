import { describe, expect, it } from 'vitest';
import type { Class } from '@buxa/contracts';
import { classRows } from '../classRows';
import { ask, turnOn, world } from './fixtures';

/** One meeting day of the series `s1`, 9:00 to 10:00 in Sydney, which is 23:00 UTC the day before. */
const day = (id: string, utcDate: string, extra: Partial<Class> = {}): Class =>
  ({
    id,
    seriesId: 's1',
    sessionId: 'session',
    sessionName: 'Summer',
    name: 'Art',
    ageRange: { minAge: 6, maxAge: 9 },
    capacity: 12,
    location: 'Studio',
    startsAt: `${utcDate}T23:00:00.000Z`,
    endsAt: `${utcDate}T23:59:00.000Z`,
    instructorIds: [],
    instructors: [],
    occurrenceStatus: 'active',
    ...extra,
  }) as Class;

describe('class rows', () => {
  it('gives one row per class, with camp days and camp time', () => {
    const rows = classRows(
      [
        day('b', '2027-07-06'),
        day('a', '2027-07-04'),
        day('c', '2027-07-11', { instructorIds: ['i'], instructors: [{ id: 'i', name: 'Sam Lee' }] }),
        day('x', '2027-07-13', { occurrenceStatus: 'cancelled' }),
      ],
      'Australia/Sydney',
      '24h',
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 's1',
      classId: 'a',
      days: 'Mon, Wed',
      time: '09:00–09:59',
      startsOn: '2027-07-05',
      endsOn: '2027-07-12',
      meetings: 3,
      meetingsWithoutInstructor: 2,
      instructors: [{ id: 'i', name: 'Sam Lee' }],
    });
    expect(JSON.stringify(rows)).not.toContain('T23:00');
    expect(classRows([day('a', '2027-07-04')], 'Australia/Sydney', '12h')[0]?.time).toBe('9:00 AM–9:59 AM');
  });

  it('reaches the model as one row per class, past the usual page of 25', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');
    const session = await w.classes.createSession(admin, {
      name: 'Summer',
      description: '',
      startsOn: '2027-07-05',
      endsOn: '2027-07-30',
    });
    if (!session.ok) {
      throw new Error(session.failure.message);
    }
    for (let i = 0; i < 30; i += 1) {
      const added = await w.classes.addSeries(admin, session.value.id, {
        name: `Class ${i}`,
        ageRange: { minAge: 6, maxAge: 9 },
        capacity: 10,
        location: `Room ${i}`,
        instructorIds: [],
        weekdays: [1, 3],
        startsAt: '2027-07-05T09:00',
        endsAt: '2027-07-30T10:00',
      });
      expect(added.ok).toBe(true);
    }

    const outcome = await w.assistant.ask(admin, ask('classes.list', {}));
    const result = outcome.kind === 'answer' ? outcome.results[0] : undefined;

    expect(result?.data).toHaveLength(30);
    expect(result?.note).toContain('That is all of them');
    expect(result?.data[0]).toMatchObject({ days: 'Mon, Wed', time: '09:00–10:00', meetings: 8, instructors: [] });
    expect(w.model.requests[0]?.today).toBe('2027-07-01');
  });
});
