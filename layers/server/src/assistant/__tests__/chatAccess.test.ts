import { describe, expect, it } from 'vitest';
import { accessOf, stillAllowed } from '../access';
import { ask, turnOn, world } from './fixtures';

describe('a saved chat after access is reduced', () => {
  it('sends the model nothing from before, and shows the old replies as hidden', async () => {
    const w = world();
    await turnOn(w);
    const before = w.actorFor('staff', 'person');
    const first = await w.assistant.chats.send(before, null, ask('sessions.list', {}, 'What is on?'));
    const after = w.actorFor('viewer', 'person');
    w.model.requests.length = 0;

    await w.assistant.chats.send(after, first.chatId, 'And again?');
    const shown = await w.assistant.chats.open(after, first.chatId ?? '');

    expect(w.model.requests[0]?.history).toBeUndefined();
    expect(shown?.[0]).toMatchObject({ from: 'you' });
    expect(shown?.[1]).toEqual({ from: 'assistant', kind: 'hidden' });
  });

  it('keeps history when access grows, and hides it when the assistant is turned off for the role', async () => {
    const w = world();
    await turnOn(w);
    const staff = w.actorFor('staff', 'person');
    const { chatId } = await w.assistant.chats.send(staff, null, 'List the sessions');

    expect((await w.assistant.chats.open(w.actorFor('admin', 'person'), chatId ?? ''))?.[1]).toMatchObject({
      kind: 'answer',
    });
    await w.assistant.setRoles(w.actorFor('admin'), { admins: true, teachers: false });
    expect((await w.assistant.chats.open(staff, chatId ?? ''))?.[1]).toEqual({ from: 'assistant', kind: 'hidden' });
  });

  it('counts a lost class, board or child-details right, and not camp-wide access gained', async () => {
    const w = world();
    const teacher = { ...w.actorFor('viewer'), instructor: true };
    const deps = { classes: w.classes, kanban: w.kanban, childData: false };

    expect(await accessOf(teacher, deps)).not.toContain('scope:camp');
    expect(await accessOf(w.actorFor('staff'), deps)).toContain('people:read_child_details');
    expect(stillAllowed(['events:read', 'class:a', 'class:b'], ['events:read', 'class:a'])).toBe(false);
    expect(stillAllowed(['board:a'], [])).toBe(false);
    expect(stillAllowed(['child-data'], ['scope:camp'])).toBe(false);
    expect(stillAllowed(['class:a', 'board:b'], ['scope:camp'])).toBe(true);
    expect(stillAllowed(undefined, ['scope:camp'])).toBe(false);
  });
});
