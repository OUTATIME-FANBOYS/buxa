import { randomUUID } from 'node:crypto';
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

  it('hides a reply once the person is removed from a project they could see when it was written', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');
    const staff = w.actorFor('staff', randomUUID());
    const board = await w.kanban.createBoard(admin, { name: 'Trips', description: '' });
    await w.kanban.addProjectMember(admin, board.id, { personId: staff.userId });
    const { chatId } = await w.assistant.chats.send(staff, null, ask('tasks.list', { boardId: board.id }, 'Tasks?'));
    expect((await w.assistant.chats.open(staff, chatId ?? ''))?.[1]).toMatchObject({ kind: 'answer' });

    await w.kanban.removeProjectMember(admin, board.id, staff.userId);
    w.model.requests.length = 0;
    await w.assistant.chats.send(staff, chatId, 'And now?');

    expect(w.model.requests[0]?.history).toBeUndefined();
    expect((await w.assistant.chats.open(staff, chatId ?? ''))?.[1]).toEqual({ from: 'assistant', kind: 'hidden' });
  });

  it('hides a reply, and sends nothing of it, once its area is switched off', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');
    const { chatId } = await w.assistant.chats.send(admin, null, ask('sessions.list', {}, 'What is on?'));
    // A follow-up that reads nothing can still repeat the first answer, so it goes with it.
    await w.assistant.chats.send(admin, chatId, 'Say that again');
    await w.assistant.setSwitches(admin, { 'projects.read': false });
    expect((await w.assistant.chats.open(admin, chatId ?? ''))?.[1]).toMatchObject({ kind: 'answer' });

    await w.assistant.setSwitches(admin, { 'sessions.read': false });
    w.model.requests.length = 0;
    await w.assistant.chats.send(admin, chatId, 'And now?');
    const shown = await w.assistant.chats.open(admin, chatId ?? '');

    // The person's own words still go with the question; nothing read from the area does.
    expect(w.model.requests[0]?.history?.map(item => item.from)).toEqual(['you', 'you']);
    expect([shown?.[1], shown?.[3]]).toEqual([
      { from: 'assistant', kind: 'hidden' },
      { from: 'assistant', kind: 'hidden' },
    ]);
  });

  it('counts a lost class, board or child-details right, and not wider access gained', async () => {
    const w = world();
    const teacher = { ...w.actorFor('viewer'), instructor: true };
    const deps = { classes: w.classes, kanban: w.kanban, childData: false };

    expect(await accessOf(teacher, deps)).not.toContain('scope:classes');
    expect(await accessOf(w.actorFor('staff'), deps)).toContain('people:read_child_details');
    expect(await accessOf(w.actorFor('staff'), deps)).not.toContain('scope:boards');
    expect(stillAllowed(['events:read', 'class:a', 'class:b'], ['events:read', 'class:a'])).toBe(false);
    expect(stillAllowed(['board:a'], ['scope:classes'])).toBe(false);
    expect(stillAllowed(['scope:boards'], ['board:a'])).toBe(false);
    expect(stillAllowed(['child-data'], ['scope:classes'])).toBe(false);
    expect(stillAllowed(['class:a', 'board:b'], ['scope:classes', 'scope:boards'])).toBe(true);
    expect(stillAllowed(undefined, ['scope:classes'])).toBe(false);
  });
});
