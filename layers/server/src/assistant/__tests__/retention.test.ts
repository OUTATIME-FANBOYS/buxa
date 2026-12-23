import { describe, expect, it } from 'vitest';
import { ask, turnOn, world } from './fixtures';

const PLAN = {
  name: 'Summer Art',
  startDate: '2027-07-05',
  endDate: '2027-07-16',
  ageMin: 6,
  ageMax: 9,
  classes: [{ name: 'Painting', days: [1, 3], startTime: '09:00', endTime: '10:00', room: 'Studio', places: 10 }],
};
const DAY = 24 * 60 * 60 * 1000;

describe('what is kept of a request', () => {
  it('stores audit rows and drafts only with names and phone numbers removed', async () => {
    const w = world();
    await turnOn(w);
    const name = 'Zephyrine Quill';
    w.knownNames.push(name);
    const actor = w.actorFor('admin');

    await w.assistant.ask(actor, ask('task.move', { nonsense: true }, `Move the task for ${name}, call 416-555-0134.`));
    await w.assistant.ask(actor, ask('session.propose', PLAN, `A session for ${name}`));
    const records = JSON.stringify([
      w.store.auditRows.map(row => ('request' in row.data ? row.data.request : '')),
      w.store.drafts.map(d => d.requestText),
    ]);

    expect(w.store.drafts).toHaveLength(1);
    expect(records).toContain('[person 1]');
    expect(records).not.toContain(name);
    expect(records).not.toContain('555-0134');
  });

  it("forgets the request of an old draft that was never confirmed, and deletes the person's old chats", async () => {
    const w = world();
    await turnOn(w);
    const actor = w.actorFor('admin');
    const { chatId } = await w.assistant.chats.send(actor, null, ask('session.propose', PLAN, 'Art please'));

    await w.assistant.chats.tidy(actor);
    expect(w.store.drafts[0]?.requestText).not.toBe('[removed]');
    w.clock.at = new Date(w.clock.at.getTime() + 31 * DAY);
    await w.assistant.chats.tidy(actor);

    expect(w.store.drafts[0]?.requestText).toBe('[removed]');
    expect(await w.chats.messages(actor, chatId ?? '', new Date(0))).toBeNull();
  });
});
