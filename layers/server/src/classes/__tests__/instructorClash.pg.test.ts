import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { createClassService } from '../ClassService';
import { PgImportRepository } from '../import/PgImportRepository';
import { createClassFixture, makeSession, sessionInput, uniqueLocation, type ClassFixture } from './pgClassFixture';

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('one instructor cannot teach two classes at once (Postgres)', () => {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  let fx: ClassFixture;
  let sessionId: string;
  let otherSessionId: string;

  beforeAll(async () => {
    await migrate(pool);
    fx = await createClassFixture(pool);
    sessionId = (await makeSession(fx.repo, fx.actor)).id;
    otherSessionId = (await makeSession(fx.repo, fx.actor)).id;
  });
  afterAll(async () => {
    await fx.close();
    await pool.end();
  });

  const teacher = () => fx.addPerson(fx.orgA, '1990-01-01', 'Ada');
  /** A class in its own room, so only the instructor can clash. */
  const taughtBy = (id: string, from: number, to: number, name = 'Robotics') =>
    sessionInput(from, to, { name, location: uniqueLocation(), instructorIds: [id] });
  const service = () => createClassService({ repo: fx.repo, timezoneOf: () => Promise.resolve('Australia/Sydney') });

  it('refuses an overlap in another session and names the class and its time; back-to-back is fine', async () => {
    const ada = await teacher();
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 9, 10));
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 10, 11, 'Choir'));

    const refused = await service().addClass(fx.actor, otherSessionId, taughtBy(ada, 8, 10, 'Pottery'));

    expect(refused).toMatchObject({
      ok: false,
      failure: {
        reason: 'class_clash',
        message:
          'Pottery on 2027-07-05 clashes with Robotics (Mon 5 Jul, 09:00-10:00): Ada Test teaches both. An instructor cannot teach two classes at once. Choose other times or another instructor; nothing was saved.',
      },
    });
  });

  it('refuses assigning, moving and restoring into a clash, and a recurring class with one clashing day', async () => {
    const ada = await teacher();
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 11, 12));
    const free = await fx.repo.addClass(fx.actor, sessionId, { ...taughtBy(ada, 12, 13), instructorIds: [] });
    const later = await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 13, 14));
    const clash = { kind: 'recurrence-refused', reason: 'class_clash' };

    await expect(
      fx.repo.updateClass(fx.actor, free.id, { ...taughtBy(ada, 11, 12), location: free.location }),
    ).rejects.toMatchObject(clash);
    await expect(fx.repo.updateClass(fx.actor, later.id, taughtBy(ada, 11, 12))).rejects.toMatchObject(clash);

    await fx.repo.setOccurrenceStatus(fx.actor, later.id, { kind: 'cancel', reason: 'Rain' });
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 13, 14, 'Cover'));
    await expect(fx.repo.setOccurrenceStatus(fx.actor, later.id, { kind: 'restore' })).rejects.toMatchObject(clash);

    const day = (date: string) => ({ startsAt: `${date}T11:30:00+10:00`, endsAt: `${date}T12:30:00+10:00` });
    const occurrences = [day('2027-07-04'), day('2027-07-05')];
    await expect(
      fx.repo.addSeries(fx.actor, otherSessionId, {
        ...taughtBy(ada, 11, 12, 'Weekly'),
        weekdays: [1, 7],
        seriesStartsAt: occurrences[0].startsAt,
        seriesEndsAt: occurrences[1].endsAt,
        occurrences,
      }),
    ).rejects.toMatchObject(clash);
  });

  it('two saves at the same moment: exactly one is written', async () => {
    for (let trial = 0; trial < 5; trial++) {
      const ada = await teacher();
      const results = await Promise.allSettled([
        fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 14, 16)),
        fx.repo.addClass(fx.actor, otherSessionId, taughtBy(ada, 15, 17)),
      ]);
      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    }
  });

  it('a clash saved earlier does not block other edits, only new times or instructors', async () => {
    const ada = await teacher();
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 17, 18));
    const second = await fx.repo.addClass(fx.actor, sessionId, { ...taughtBy(ada, 17, 18), instructorIds: [] });
    // Old data: the link is written with its check off. The table's owner may do that (CI is not a superuser), and inside one
    // transaction no other connection ever sees the trigger disabled.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE class_day_instructors DISABLE TRIGGER class_day_instructors_overlap');
      await client.query('INSERT INTO class_day_instructors (org_id, class_day_id, person_id) VALUES ($1, $2, $3)', [
        fx.orgA,
        second.id,
        ada,
      ]);
      await client.query('ALTER TABLE class_day_instructors ENABLE TRIGGER class_day_instructors_overlap');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    const same = { ...taughtBy(ada, 17, 18, 'Renamed'), location: second.location, capacity: 7 };

    await expect(fx.repo.updateClass(fx.actor, second.id, same)).resolves.toMatchObject({ name: 'Renamed' });
    await expect(
      fx.repo.updateClass(fx.actor, second.id, { ...same, endsAt: '2027-07-05T18:30:00+10:00' }),
    ).rejects.toMatchObject({ reason: 'class_clash' });
  });

  it('an import that moves a class onto its instructor’s other class is refused with the reason', async () => {
    const ada = await teacher();
    await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 19, 20));
    const moving = await fx.repo.addClass(fx.actor, sessionId, taughtBy(ada, 20, 21, 'Mover'));
    const imports = new PgImportRepository(pool);
    const listed = await imports.listCampSessions(fx.actor.userId, fx.orgA);
    expect(listed.find(s => s.id === moving.id)?.instructorIds).toEqual([ada]);

    await expect(
      imports.applyImport(fx.actor, { fileName: 'move.csv', rows: 1, created: 0, updated: 1, refused: 0 }, [
        {
          rowNumber: 2,
          kind: 'update',
          sessionId: moving.id,
          classId: sessionId,
          name: 'Mover',
          ageRange: { minAge: 8, maxAge: 12 },
          startsAt: '2027-07-05T09:30:00.000Z',
          endsAt: '2027-07-05T10:30:00.000Z',
          location: moving.location,
          capacity: 5,
          externalKey: null,
          instructorNames: [],
          ratio: null,
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('clashes with Robotics') });
  });
});
