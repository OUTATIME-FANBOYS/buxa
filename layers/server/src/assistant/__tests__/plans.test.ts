import { describe, expect, it } from 'vitest';
import type { AssistantModel } from '../model';
import { turnOn, world } from './fixtures';

const session = (name: string, ages: [number, number]) => ({
  tool: 'session.propose',
  args: { name, startDate: '2027-08-02', endDate: '2027-08-13', ageMin: ages[0], ageMax: ages[1] },
});

/** A model that proposes what the test lines up, one list per turn. */
function proposing(...turns: Array<ReturnType<typeof session>[]>): AssistantModel {
  return { respond: () => Promise.resolve({ text: '', calls: turns.shift() ?? [] }) };
}

async function ready(model: AssistantModel) {
  const w = world(model);
  await turnOn(w);

  return { w, admin: w.actorFor('admin') };
}

const three = [session('Watercolor 1', [4, 6]), session('Watercolor 2', [7, 9]), session('Watercolor 3', [10, 12])];

describe('several sessions from one message', () => {
  it('drafts each one, with no classes, and creates only the one confirmed', async () => {
    const { w, admin } = await ready(proposing(three));

    const outcome = await w.assistant.ask(admin, 'Set up Watercolor 1 to 3, no classes yet');

    if (outcome.kind !== 'plans') {
      throw new Error(outcome.kind);
    }
    expect(outcome.plans.map(plan => [plan.input.name, plan.input.classes])).toEqual([
      ['Watercolor 1', []],
      ['Watercolor 2', []],
      ['Watercolor 3', []],
    ]);
    expect(outcome.plans.flatMap(plan => plan.checks.filter(check => check.status === 'blocker'))).toEqual([]);

    const created = await w.assistant.plans.confirm(admin, outcome.plans[1]?.draftId ?? '');

    expect(created).toMatchObject({ kind: 'created', sessionName: 'Watercolor 2', classes: [] });
    const listed = await w.classes.listSessions(admin);
    expect(listed.ok && listed.value.map(s => s.name)).toEqual(['Watercolor 2']);
  });

  it('replaces only the draft that is drafted again, and keeps the others', async () => {
    const { w, admin } = await ready(proposing(three, [session('Watercolor 2', [8, 9])]));
    const first = await w.assistant.chats.send(admin, null, 'Set up three', '24h');

    const second = await w.assistant.chats.send(admin, first.chatId, 'Watercolor 2 is ages 8 to 9', '24h');

    if (first.outcome.kind !== 'plans') {
      throw new Error(first.outcome.kind);
    }
    expect(second.superseded).toEqual([first.outcome.plans[1]?.draftId]);
  });

  it('drafts nothing past the limit', async () => {
    const six = [1, 2, 3, 4, 5, 6].map(n => session(`Week ${n}`, [4, 6]));
    const { w, admin } = await ready(proposing(six));

    expect(await w.assistant.ask(admin, 'Set up six weeks')).toEqual({
      kind: 'refused',
      message: 'Ask for up to 5 sessions at a time.',
    });
  });
});
