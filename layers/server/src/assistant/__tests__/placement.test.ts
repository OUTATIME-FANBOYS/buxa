import type { Group, Room } from '@buxa/contracts';
import { describe, expect, it } from 'vitest';
import { as } from '../../classes/__tests__/fixtures';
import type { GroupService } from '../../groups/GroupService';
import type { PeopleService } from '../../people/PeopleService';
import { createCampAssistant } from '../AssistantService';
import { InMemoryChatStore } from '../InMemoryAssistantStore';
import { ask, turnOn, world } from './fixtures';

const KIDS = [
  { id: '00000000-0000-4000-8000-0000000000c1', givenName: 'Nia', familyName: 'Brook' },
  { id: '00000000-0000-4000-8000-0000000000c2', givenName: 'Otto', familyName: 'Vale' },
];
const GROUP = { id: '00000000-0000-4000-8000-0000000000d1', name: 'Otters', capacity: 10, campers: 0 } as Group;
const room = (n: number, name: string, campers = 0) =>
  ({ id: `00000000-0000-4000-8000-0000000000e${n}`, name, capacity: 5, campers }) as Room;

async function camp() {
  const w = world();
  const rooms = [room(1, 'Hall'), room(2, 'Studio', 3)];
  const assigned: string[] = [];
  const done = <T>(value: T) => Promise.resolve({ ok: true as const, value });
  const groups = {
    listGroups: () => done([{ ...GROUP }]),
    listRooms: () => done(rooms.map(r => ({ ...r }))),
    listAssignments: () => done(assigned.map(personId => ({ personId, role: 'camper' }))),
    groupsFittingAges: () => done([GROUP.id]),
    previewPlacements: (_actor: unknown, input: { placements: Array<{ personId: string }> }) =>
      done({ items: input.placements.map(p => ({ personId: p.personId, decision: { kind: 'allow' } })) }),
    assign: (_actor: unknown, input: { personId: string }) => {
      assigned.push(input.personId);

      return done({ id: input.personId });
    },
  } as unknown as GroupService;
  const people = {
    list: () => Promise.resolve(KIDS.map(k => ({ ...k, roles: ['camper'], archived: false }))),
  } as unknown as PeopleService;
  const assistant = createCampAssistant({
    classes: w.classes,
    kanban: w.kanban,
    groups,
    people,
    model: w.model,
    drafts: w.store,
    chats: new InMemoryChatStore(),
    killSwitch: w.store,
    audit: w.store,
    now: () => w.clock.at,
    timezoneOf: () => Promise.resolve('America/Toronto'),
    knownNames: () => Promise.resolve(KIDS.flatMap(k => [`${k.givenName} ${k.familyName}`])),
    atomically: (_caller, work) => work(),
  });
  const admin = w.actorFor('admin');
  await turnOn(w, as('owner'));
  const session = await w.classes.createSession(admin, {
    name: 'July',
    description: '',
    startsOn: '2027-07-05',
    endsOn: '2027-07-16',
  });
  if (!session.ok) {
    throw new Error(session.failure.message);
  }
  const outcome = await assistant.ask(admin, ask('placement.auto', { session: 'July' }, 'Place everyone.'));
  if (outcome.kind !== 'change') {
    throw new Error(JSON.stringify(outcome));
  }

  return { w, assistant, admin, rooms, assigned, change: outcome.change };
}

describe('placing campers', () => {
  it('keeps children out of the model request, the stored proposal and the audit rows', async () => {
    const { w, change } = await camp();

    expect(change.items.map(i => i.label)).toEqual(['Nia Brook', 'Otto Vale']);
    const kept = JSON.stringify([w.model.requests, w.store.drafts, w.store.auditRows]);
    expect(kept).not.toMatch(/Nia|Brook|Otto|Vale/);
  });

  it('pauses before saving when a room has filled, offers rooms with space, and goes on with the answer', async () => {
    const { assistant, admin, rooms, assigned, change } = await camp();
    const keys = change.items.map(i => i.key);
    rooms[0].campers = 5;

    const paused = await assistant.changes.apply(admin, change.draftId, keys);

    expect(paused).toMatchObject({ kind: 'paused', run: { state: 'needs_input' } });
    expect(assigned).toEqual([]);
    const question = paused.kind === 'paused' ? paused.run.question! : undefined;
    expect(question?.choices.map(c => c.label)).toEqual(['Studio (2 places free)', 'Leave this one out']);

    let outcome = await assistant.changes.apply(admin, change.draftId, keys, '24h', {
      key: question!.key,
      choice: question!.choices[0].id,
    });
    // The second child was proposed for the full room too.
    expect(outcome.kind).toBe('paused');
    const next = outcome.kind === 'paused' ? outcome.run.question! : undefined;
    outcome = await assistant.changes.apply(admin, change.draftId, keys, '24h', {
      key: next!.key,
      choice: 'leave-out',
    });

    expect(outcome).toMatchObject({ run: { state: 'partial', steps: [{ state: 'done' }, { skipped: true }] } });
    expect(assigned).toEqual([keys[0]]);
  });

  it('expires a paused run after 30 minutes with nothing saved', async () => {
    const { w, assistant, admin, rooms, assigned, change } = await camp();
    rooms[0].campers = 5;
    await assistant.changes.apply(
      admin,
      change.draftId,
      change.items.map(i => i.key),
    );

    w.clock.at = new Date(w.clock.at.getTime() + 31 * 60_000);
    const late = await assistant.changes.apply(admin, change.draftId, []);

    expect(late).toMatchObject({ kind: 'refused' });
    expect(assigned).toEqual([]);
  });
});
