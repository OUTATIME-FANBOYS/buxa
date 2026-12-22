import { describe, expect, it } from 'vitest';
import { ASSISTANT_CHAT_RETENTION_DAYS, ASSISTANT_DRAFT_TTL_MS } from '../types';
import { ask, turnOn, world, type World } from './fixtures';

const PLAN = {
  name: 'Summer Art',
  startDate: '2027-07-05',
  endDate: '2027-07-16',
  ageMin: 6,
  ageMax: 9,
  classes: [{ name: 'Painting', days: [1, 3], startTime: '09:00', endTime: '10:00', room: 'Studio', places: 10 }],
};
const TWELVE = { ...PLAN, classes: [{ ...PLAN.classes[0], places: 12 }] };

async function ready() {
  const w = world();
  await turnOn(w);

  return { w, admin: w.actorFor('admin') };
}

const send = (w: World, chatId: string | null, text: string) =>
  w.assistant.chats.send(w.actorFor('admin'), chatId, text);
const draftIdOf = (result: Awaited<ReturnType<typeof send>>) => {
  if (result.outcome.kind !== 'plan') {
    throw new Error(result.outcome.kind);
  }

  return result.outcome.plan.draftId;
};
const statesOf = async (w: World, chatId: string) =>
  (await w.assistant.chats.open(w.actorFor('admin'), chatId))?.flatMap(entry =>
    entry.from === 'assistant' && entry.kind === 'plan' ? [entry.state] : [],
  );

describe('saved chats', () => {
  it('belong to one person: no one else can list, open, add to or delete them, the owner included', async () => {
    const { w, admin } = await ready();
    const { chatId } = await send(w, null, 'List the sessions');
    const owner = w.actorFor('owner');

    expect(await w.assistant.chats.list(owner)).toEqual([]);
    expect(await w.assistant.chats.open(owner, chatId ?? '')).toBeNull();
    expect(await w.assistant.chats.remove(owner, chatId ?? '')).toBe(false);
    const theirs = await w.assistant.chats.send(owner, chatId, 'List the sessions');
    expect(theirs.chatId).not.toBe(chatId);
    expect(w.model.requests.at(-1)?.history).toBeUndefined();
    expect((await w.assistant.chats.list(admin)).map(chat => chat.title)).toEqual(['List the sessions']);
  });

  it('save what the screen showed, never the rows read', async () => {
    const { w, admin } = await ready();
    await w.classes.createSession(admin, {
      name: 'Secret Session',
      description: '',
      startsOn: '2027-07-05',
      endsOn: '2027-07-16',
    });
    const { chatId } = await send(w, null, ask('sessions.list', {}, 'List them'));

    expect(w.chats.chats[0]?.messages[1]).toEqual({
      access: expect.arrayContaining(['scope:classes']),
      from: 'assistant',
      kind: 'answer',
      text: 'Found 1 item.',
      read: ['sessions.list'],
    });
    expect(JSON.stringify(w.chats.chats)).not.toContain('Secret Session');
    expect(await w.assistant.chats.open(admin, chatId ?? '')).toHaveLength(2);
  });

  it('send only the last few messages, with names and phone numbers withheld from them', async () => {
    const { w } = await ready();
    w.knownNames.push('Liam Brien');
    let chatId: string | null = null;
    for (const text of ['first question', 'ring Liam on 0412 345 678', 'third', 'fourth']) {
      chatId = (await send(w, chatId, text)).chatId;
    }
    w.model.requests.length = 0;
    await send(w, chatId, 'and again');

    const history = w.model.requests[0]?.history ?? [];
    expect(history).toHaveLength(6);
    expect(JSON.stringify(history)).not.toMatch(/first question|Liam|0412/);
    expect(JSON.stringify(history)).toContain('[person 1]');
    expect(JSON.stringify(history)).toContain('[phone removed]');
  });

  it('a follow-up drafts again, and the old draft can no longer be created', async () => {
    const { w, admin } = await ready();
    const first = await send(w, null, ask('session.propose', PLAN, 'draft it'));
    const second = await send(w, first.chatId, ask('session.propose', TWELVE, 'make it 12 places instead'));

    expect(w.model.requests.at(-1)?.history?.[1]?.text).toContain('"places":10');
    expect(second.superseded).toEqual([draftIdOf(first)]);
    expect((await w.assistant.plans.confirm(admin, draftIdOf(first))).kind).toBe('refused');
    expect(await statesOf(w, first.chatId ?? '')).toEqual(['closed', 'pending']);
    expect((await w.classes.listSessions(admin)).ok).toBe(true);
    expect(w.store.auditRows.filter(row => row.action === 'assistant.create_session')).toEqual([]);
  });

  it('a reopened chat shows a draft as it stands: created, discarded or expired', async () => {
    const { w, admin } = await ready();
    const made = await send(w, null, ask('session.propose', PLAN));
    await w.assistant.plans.confirm(admin, draftIdOf(made));
    const dropped = await send(w, null, ask('session.propose', { ...PLAN, name: 'Dropped' }));
    await w.assistant.plans.discard(admin, draftIdOf(dropped));
    const late = await send(w, null, ask('session.propose', { ...PLAN, name: 'Late' }));

    expect(await statesOf(w, made.chatId ?? '')).toEqual(['created']);
    expect(await statesOf(w, dropped.chatId ?? '')).toEqual(['closed']);
    expect(await statesOf(w, late.chatId ?? '')).toEqual(['pending']);
    w.clock.at = new Date(w.clock.at.getTime() + ASSISTANT_DRAFT_TTL_MS);
    expect(await statesOf(w, late.chatId ?? '')).toEqual(['closed']);
  });

  it('are gone after 30 days, and opening the panel deletes them', async () => {
    const { w, admin } = await ready();
    const { chatId } = await send(w, null, 'List the sessions');
    w.clock.at = new Date(w.clock.at.getTime() + ASSISTANT_CHAT_RETENTION_DAYS * 86_400_000 + 1);

    expect(await w.assistant.chats.list(admin)).toEqual([]);
    expect(await w.assistant.chats.open(admin, chatId ?? '')).toBeNull();
    await w.assistant.chats.tidy(admin);
    expect(w.chats.chats).toEqual([]);
  });

  it('can be deleted by the person, and nothing is kept when no model is connected', async () => {
    const { w, admin } = await ready();
    const { chatId } = await send(w, null, 'List the sessions');

    expect(await w.assistant.chats.remove(admin, chatId ?? '')).toBe(true);
    expect(await w.assistant.chats.open(admin, chatId ?? '')).toBeNull();
    await w.assistant.setRoles(admin, { admins: false, teachers: true });
    expect((await send(w, null, 'List the sessions')).chatId).toBeNull();
    expect(w.chats.chats).toEqual([]);
  });
});
