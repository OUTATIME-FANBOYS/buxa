import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOneTransaction, withOrg } from '@buxa/db';
import { createClassService, type ClassService } from '../../classes/ClassService';
import { createClassFixture, type ClassFixture } from '../../classes/__tests__/pgClassFixture';
import { enrolAsBuyerService } from '../../classes/__tests__/membershipFixture';
import { PgAssistantAudit, PgDraftStore } from '../PgAssistantStore';
import { createPlanService, type PlanService } from '../planService';

const url = process.env.DATABASE_URL;
const GHOST = randomUUID();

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
      // An instructor who does not exist: a class naming them passes the checks and then fails in the database.
      instructors: async () => [{ id: GHOST, name: 'Ghost Teacher' }],
      timezoneOf: async () => 'Australia/Sydney',
      enabledFor: async () => true,
      atomically: (caller, work) => withOneTransaction(pool, caller.userId, caller.orgId, work),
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

  it('leaves nothing behind when a later class fails to save', async () => {
    const count = () =>
      withOrg(pool, fx.actor.userId, fx.orgA, async db => {
        const { rows } = await db.query<{ sessions: string; series: string; days: string; made: string }>(
          `SELECT (SELECT count(*) FROM sessions) AS sessions, (SELECT count(*) FROM classes) AS series,
                  (SELECT count(*) FROM class_meetings) AS days,
                  (SELECT count(*) FROM audit_log WHERE action NOT LIKE 'assistant.%') AS made`,
        );

        return rows[0];
      });
    const before = await count();
    const shared = { days: [2], startTime: '11:00', endTime: '12:00', places: 8 };
    const proposed = await plans.propose(
      fx.actor,
      {
        name: 'Half made',
        startDate: '2027-07-05',
        endDate: '2027-07-16',
        ageMin: 8,
        ageMax: 12,
        classes: [
          { ...shared, name: 'Saves', room: 'Attic' },
          { ...shared, name: 'Fails', room: 'Cellar', instructor: 'Ghost Teacher' },
        ],
      },
      'make a session',
    );
    if (proposed.kind !== 'plan') {
      throw new Error(JSON.stringify(proposed));
    }

    const outcome = await plans.confirm(fx.actor, proposed.plan.draftId).catch(() => ({ kind: 'threw' }));

    expect(['refused', 'threw']).toContain(outcome.kind);
    expect(await count()).toEqual(before);
    expect(await names()).not.toContain('Half made');
    expect((await plans.confirm(fx.actor, proposed.plan.draftId)).kind).toBe('refused');
  });

  it('does not report success if a failure inside the transaction was swallowed', async () => {
    await expect(
      withOneTransaction(pool, fx.actor.userId, fx.orgA, async () => {
        await withOrg(pool, fx.actor.userId, fx.orgA, db => db.query('SELECT 1 / 0')).catch(() => undefined);
      }),
    ).rejects.toThrow(/nothing was saved/);
    await expect(
      withOneTransaction(pool, fx.actor.userId, fx.orgA, () =>
        withOrg(pool, fx.otherActor.userId, fx.orgB, async () => 1),
      ),
    ).rejects.toThrow(/one person and one camp/);
  });
});

describe.skipIf(!url)('run progress on Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  let fx: ClassFixture;

  beforeAll(async () => {
    await migrate(pool);
    fx = await createClassFixture(pool);
  });
  afterAll(async () => {
    await fx.close();
    await pool.end();
  });

  it('lets the person save a run and ask to stop it, on a decided draft too, and nobody else', async () => {
    const drafts = new PgDraftStore(pool);
    const me = { orgId: fx.actor.orgId, userId: fx.actor.userId };
    const id = randomUUID();
    const now = new Date();
    await drafts.insert({
      id,
      ...me,
      requestText: 'move the tasks',
      tool: 'tasks.change',
      args: {},
      summary: 'Move 1 task',
      current: null,
      next: null,
      status: 'pending',
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60_000),
      decidedAt: null,
      decisionArgs: null,
      resultId: null,
    });
    expect(await drafts.transition(me, id, 'pending', { status: 'confirmed', at: now })).toBe(true);

    await drafts.saveRun(me, id, { state: 'applying' });
    await drafts.requestStop(me, id);
    await drafts.requestStop({ ...me, userId: randomUUID() }, id);

    expect(await drafts.find(me, id)).toMatchObject({ run: { state: 'applying' }, stopRequested: true });
    expect(await drafts.find({ ...me, userId: randomUUID() }, id)).toBeNull();
  });
});
