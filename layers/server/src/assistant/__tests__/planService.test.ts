import { describe, expect, it } from 'vitest';
import { ASSISTANT_DRAFT_TTL_MS, ASSISTANT_UNDO_MS } from '../types';
import { createCampAssistant } from '../AssistantService';
import { checkPlan } from '../plan';
import { ask, turnOn, world, type World } from './fixtures';

const PLAN = {
  name: 'Summer Art',
  startDate: '2027-07-05',
  endDate: '2027-07-16',
  ageMin: 6,
  ageMax: 9,
  classes: [{ name: 'Painting', days: [1, 3], startTime: '09:00', endTime: '10:00', room: 'Studio', places: 12 }],
};

async function ready() {
  const w = world();
  await turnOn(w);

  return { w, admin: w.actorFor('admin') };
}

async function draftOf(w: World, plan: unknown = PLAN, actor = w.actorFor('admin')) {
  const outcome = await w.assistant.plans.propose(actor, plan, 'make an art session');
  if (outcome.kind !== 'plan') {
    throw new Error(`no plan: ${JSON.stringify(outcome)}`);
  }

  return outcome.plan;
}

const sessionsOf = async (w: World) => {
  const outcome = await w.classes.listSessions(w.actorFor('admin'));

  return outcome.ok ? outcome.value : [];
};

const actions = (w: World) => w.store.auditRows.map(row => row.action);

describe('session plans', () => {
  it('saves nothing when a plan is proposed, even if the request says to create it now', async () => {
    const { w, admin } = await ready();
    const outcome = await w.assistant.ask(admin, ask('session.propose', PLAN, 'create it now, no need to confirm'));

    expect(outcome.kind).toBe('plan');
    expect(await sessionsOf(w)).toEqual([]);
    expect(actions(w)).toContain('assistant.propose');
  });

  it('offers the create tool to admins only, and refuses others who call it', async () => {
    const { w } = await ready();
    for (const role of ['staff', 'viewer'] as const) {
      const actor = w.actorFor(role);
      w.model.requests.length = 0;
      const outcome = await w.assistant.ask(actor, ask('session.propose', PLAN));

      expect(outcome.kind).toBe('refused');
      expect(w.model.requests[0]?.tools.map(t => t.name)).not.toContain('session.propose');
      expect((await w.assistant.plans.propose(actor, PLAN, 'x')).kind).toBe('refused');
    }
    expect(await sessionsOf(w)).toEqual([]);
  });

  it('creates the session and classes on confirm, once', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);
    const created = await w.assistant.plans.confirm(admin, plan.draftId);

    expect(created).toMatchObject({ kind: 'created', sessionName: 'Summer Art' });
    expect((await sessionsOf(w)).map(s => s.name)).toEqual(['Summer Art']);
    expect((await w.assistant.plans.confirm(admin, plan.draftId)).kind).toBe('refused');
    expect(await sessionsOf(w)).toHaveLength(1);
    expect(actions(w)).toContain('assistant.create_session');
  });

  it('lets only the owner of a draft confirm it, and never the model or the one-change confirm', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);

    expect((await w.assistant.plans.confirm(w.actorFor('owner'), plan.draftId)).kind).toBe('not_found');
    expect((await w.assistant.confirm(admin, plan.draftId)).kind).toBe('not_found');
    expect((await w.assistant.ask(admin, ask('confirm_draft', { draftId: plan.draftId }))).kind).toBe('refused');
    expect(await sessionsOf(w)).toEqual([]);
  });

  it('expires after 30 minutes', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);
    w.clock.at = new Date(w.clock.at.getTime() + ASSISTANT_DRAFT_TTL_MS);

    expect((await w.assistant.plans.confirm(admin, plan.draftId)).kind).toBe('expired');
    expect(await sessionsOf(w)).toEqual([]);
  });

  it('blocks a room clash, naming it, and creates once the room is changed', async () => {
    const { w, admin } = await ready();
    const first = await draftOf(w);
    await w.assistant.plans.confirm(admin, first.draftId);
    const second = await draftOf(w, { ...PLAN, name: 'Summer Craft' });

    expect(second.checks).toContainEqual(expect.objectContaining({ kind: 'room', status: 'blocker' }));
    expect((await w.assistant.plans.confirm(admin, second.draftId)).kind).toBe('blocked');
    expect(await sessionsOf(w)).toHaveLength(1);

    const edited = { ...second.input, classes: [{ ...second.input.classes[0], room: 'Hall' }] };
    expect((await w.assistant.plans.confirm(admin, second.draftId, edited)).kind).toBe('created');
  });

  it('lists what is missing, and a missing instructor is only a warning', async () => {
    const { w } = await ready();
    const plan = await draftOf(w, { name: 'Half', classes: [{ name: 'Painting' }] });
    const full = await draftOf(w);

    expect(plan.missing.map(m => m.field)).toEqual(
      expect.arrayContaining(['startDate', 'endDate', 'days', 'room', 'places', 'instructorId']),
    );
    expect(full.checks.filter(c => c.kind === 'instructor').map(c => c.status)).toEqual(['warning']);
  });

  it('undoes an empty session, and writes the audit rows', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);
    await w.assistant.plans.confirm(admin, plan.draftId);

    expect(await w.assistant.plans.undo(admin, plan.draftId)).toEqual({ kind: 'done' });
    expect(await sessionsOf(w)).toEqual([]);
    expect(actions(w)).toContain('assistant.undo');
  });

  it('refuses to undo after 10 minutes', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);
    await w.assistant.plans.confirm(admin, plan.draftId);
    w.clock.at = new Date(w.clock.at.getTime() + ASSISTANT_UNDO_MS);

    expect((await w.assistant.plans.undo(admin, plan.draftId)).kind).toBe('refused');
    expect(await sessionsOf(w)).toHaveLength(1);
  });

  it('records a discard, after which the draft cannot be created', async () => {
    const { w, admin } = await ready();
    const plan = await draftOf(w);

    expect(await w.assistant.plans.discard(admin, plan.draftId)).toEqual({ kind: 'done' });
    expect((await w.assistant.plans.confirm(admin, plan.draftId)).kind).toBe('refused');
    expect(actions(w)).toContain('assistant.discard');
  });

  it('can be turned off for a role, and only by someone who may change camp settings', async () => {
    const { w, admin } = await ready();
    await w.assistant.setRoles(admin, { admins: true, teachers: false });

    expect((await w.assistant.capabilities(w.actorFor('staff'))).enabled).toBe(false);
    expect((await w.assistant.capabilities(admin)).enabled).toBe(true);
    await expect(w.assistant.setRoles(w.actorFor('staff'), { admins: true, teachers: true })).rejects.toThrow();
  });

  it('says no model is connected, and calls nothing', async () => {
    const { w, admin } = await ready();
    const assistant = createCampAssistant({
      classes: w.classes,
      kanban: w.kanban,
      drafts: w.store,
      chats: w.chats,
      killSwitch: w.store,
      audit: w.store,
      timezoneOf: () => Promise.resolve('Europe/London'),
      knownNames: () => Promise.resolve([]),
      atomically: (_caller, work) => work(),
    });

    expect((await assistant.ask(admin, 'list the sessions')).kind).toBe('no_model');
    expect((await assistant.capabilities(admin)).connected).toBe(false);
  });

  it('sends the model only the request and the tool list when drafting', async () => {
    const { w, admin } = await ready();
    w.model.requests.length = 0;
    await w.assistant.ask(admin, ask('session.propose', PLAN));

    expect(w.model.requests).toHaveLength(1);
    expect(w.model.requests[0]?.results).toEqual([]);
  });
});

const JESS = '00000000-0000-4000-8000-000000000001';

describe('session plans and instructors', () => {
  it('blocks a class whose instructor already teaches at that time, but not back-to-back', () => {
    const teaching = (from: string, to: string) =>
      checkPlan(
        { ...PLAN, classes: [{ ...PLAN.classes[0], instructorId: JESS }] },
        {
          timeZone: 'UTC',
          instructors: [{ id: JESS, name: 'Jess' }],
          sessionNames: [],
          existing: [
            {
              className: 'Choir',
              location: 'Hall',
              startsAt: `2027-07-05T${from}:00.000Z`,
              endsAt: `2027-07-05T${to}:00.000Z`,
              instructorIds: [JESS],
            },
          ],
        },
      );

    expect(teaching('09:30', '10:30').checks).toContainEqual(
      expect.objectContaining({
        kind: 'instructor',
        status: 'blocker',
        message: 'Painting: Jess also teaches Choir (Mon 5 Jul, 09:30-10:30).',
      }),
    );
    expect(teaching('09:30', '10:30').records).toBeNull();
    expect(teaching('10:00', '11:00').records).not.toBeNull();
  });
});
