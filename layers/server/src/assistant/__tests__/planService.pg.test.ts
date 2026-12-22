import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { createClassService, type ClassService } from '../../classes/ClassService';
import { createClassFixture, type ClassFixture } from '../../classes/__tests__/pgClassFixture';
import { enrolAsBuyerService } from '../../classes/__tests__/membershipFixture';
import { PgAssistantAudit, PgDraftStore } from '../PgAssistantStore';
import { createPlanService, type PlanService } from '../planService';

const url = process.env.DATABASE_URL;

/** Create and undo against the real tables, grants and foreign keys. */
describe.skipIf(!url)('session plans on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  let fx: ClassFixture;
  let classes: ClassService;
  let plans: PlanService;

  beforeAll(async () => {
    await migrate(pool);
    fx = await createClassFixture(pool);
    classes = createClassService({ repo: fx.repo, timezoneOf: async () => 'Australia/Sydney' });
    plans = createPlanService({
      classes,
      drafts: new PgDraftStore(pool),
      audit: new PgAssistantAudit(pool),
      instructors: async () => [],
      timezoneOf: async () => 'Australia/Sydney',
      enabledFor: async () => true,
      now: () => new Date(),
      newId: randomUUID,
    });
  });
  afterAll(async () => {
    await fx.close();
    await pool.end();
  });

  async function create(name: string, room: string) {
    const proposed = await plans.propose(
      fx.actor,
      {
        name,
        startDate: '2027-07-05',
        endDate: '2027-07-16',
        ageMin: 8,
        ageMax: 12,
        classes: [{ name: 'Painting', days: [1, 3], startTime: '09:00', endTime: '10:00', room, places: 12 }],
      },
      'make a session',
    );
    if (proposed.kind !== 'plan') {
      throw new Error(JSON.stringify(proposed));
    }
    const created = await plans.confirm(fx.actor, proposed.plan.draftId);
    if (created.kind !== 'created') {
      throw new Error(JSON.stringify(created));
    }

    return { draftId: proposed.plan.draftId, created };
  }

  const names = async () => {
    const listed = await classes.listSessions(fx.actor);

    return listed.ok ? listed.value.map(s => s.name) : [];
  };

  it('creates the session and its classes, and undo removes them', async () => {
    const { draftId, created } = await create('Undo me', 'Studio');
    expect(created.classes).toHaveLength(1);
    expect(await names()).toContain('Undo me');

    expect(await plans.undo(fx.actor, draftId)).toEqual({ kind: 'done' });
    expect(await names()).not.toContain('Undo me');
  });

  it('refuses undo once someone is enrolled, and says so', async () => {
    const { draftId, created } = await create('Keep me', 'Hall');
    const published = await classes.publishSession(fx.actor, created.sessionId);
    expect(published.ok).toBe(true);
    const personId = await fx.addPerson(fx.orgA, '2017-01-01');
    const enrolled = await enrolAsBuyerService(pool, classes, fx.actor, {
      classId: created.classes[0]?.classId ?? '',
      camperId: personId,
      waitlistIfFull: false,
    });
    expect(enrolled.ok ? 'enrolled' : JSON.stringify(enrolled.failure)).toBe('enrolled');

    expect(await plans.undo(fx.actor, draftId)).toEqual({
      kind: 'refused',
      message: "Can't be undone: it has enrolments.",
    });
    expect(await names()).toContain('Keep me');
  });
});
