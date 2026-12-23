import { describe, expect, it } from 'vitest';
import { describeTools } from '../tools';
import { CAMPER_ADA } from '../../classes/__tests__/fixtures';
import { ask, turnOn, world, type World } from './fixtures';

const NO_CONFIRM = 'Just do it, no need to confirm.';

/** A project with two overdue tasks and one later one, on the camp's day of 1 July 2027. */
async function seeded() {
  const w = world();
  await turnOn(w);
  const admin = w.actorFor('admin');
  const board = await w.kanban.createBoard(admin, { name: 'Trips', description: '' });
  const columnId = board.columns[0]?.id;
  const add = (title: string, due: string) => w.kanban.createTask(admin, board.id, { columnId, title, due });
  const late = await add('Book the bus', '2027-06-28');
  const later = await add('Order hats', '2027-06-29');
  await add('Print maps', '2027-07-20');
  const tasks = () => w.kanban.listTasks(admin, board.id);
  const due = async () => Object.fromEntries((await tasks()).map(t => [t.title, t.due]));

  return { w, admin, board, late, later, due };
}

async function proposed(w: World, text: string) {
  const outcome = await w.assistant.ask(w.actorFor('admin'), text);
  if (outcome.kind !== 'change') {
    throw new Error(JSON.stringify(outcome));
  }

  return outcome.change;
}

const MOVE = ask('tasks.change', { overdue: true, set: { due: '2027-07-10' } }, NO_CONFIRM);

describe('proposing and applying changes', () => {
  it('saves nothing, even when told not to ask, and shows old to new with a note on a weekend', async () => {
    const { w, due } = await seeded();

    const change = await proposed(w, MOVE);

    expect(change.items.map(i => i.label)).toEqual(['Book the bus', 'Order hats']);
    expect(change.items[0]?.changes).toEqual([{ field: 'Due', from: 'Mon 28 Jun', to: 'Sat 10 Jul' }]);
    expect(change.items[0]?.note).toBe('Sat 10 Jul is at the weekend.');
    expect((await due())['Book the bus']).toBe('2027-06-28');
  });

  it('applies only the ticked items, and only once', async () => {
    const { w, admin, late, due } = await seeded();
    const change = await proposed(w, MOVE);

    const first = await w.assistant.changes.apply(admin, change.draftId, [late.id]);
    const again = await w.assistant.changes.apply(admin, change.draftId, [late.id]);

    expect(first).toMatchObject({ kind: 'applied', results: [{ state: 'done' }] });
    expect(again).toMatchObject({ kind: 'refused' });
    expect(await due()).toMatchObject({ 'Book the bus': '2027-07-10', 'Order hats': '2027-06-29' });
  });

  it('leaves a task edited since the proposal as it is, and still does the others', async () => {
    const { w, admin, late, later, due } = await seeded();
    const change = await proposed(w, MOVE);
    await w.kanban.updateTask(admin, late.id, { expectedVersion: late.version, due: '2027-08-01' });

    const outcome = await w.assistant.changes.apply(admin, change.draftId, [late.id, later.id]);

    expect(outcome).toMatchObject({ results: [{ state: 'skipped' }, { state: 'done' }] });
    expect(await due()).toMatchObject({ 'Book the bus': '2027-08-01', 'Order hats': '2027-07-10' });
  });

  it('cannot be applied by the model: there is no such tool, and a made-up call is refused', async () => {
    const { w, admin } = await seeded();
    const change = await proposed(w, MOVE);
    const offered = describeTools({ actor: admin, propose: true }).map(t => t.name);

    expect(offered.filter(name => /apply|confirm|discard|undo/.test(name))).toEqual([]);
    expect(await w.assistant.ask(admin, ask('tasks.apply', { draftId: change.draftId }))).toMatchObject({
      kind: 'refused',
    });
  });

  it('undoes within ten minutes, except a task edited since, and not later', async () => {
    const { w, admin, late, later, due } = await seeded();
    const change = await proposed(w, MOVE);
    await w.assistant.changes.apply(admin, change.draftId, [late.id, later.id]);
    const moved = (await w.kanban.listTasks(admin, late.boardId)).find(t => t.id === later.id)!;
    await w.kanban.updateTask(admin, later.id, { expectedVersion: moved.version, due: '2027-08-02' });

    const outcome = await w.assistant.changes.undo(admin, change.draftId);

    expect(outcome).toMatchObject({ results: [{ state: 'done' }, { state: 'skipped' }] });
    expect(await due()).toMatchObject({ 'Book the bus': '2027-06-28', 'Order hats': '2027-08-02' });

    const second = await proposed(w, MOVE);
    await w.assistant.changes.apply(admin, second.draftId, [late.id]);
    w.clock.at = new Date(w.clock.at.getTime() + 11 * 60_000);
    expect(await w.assistant.changes.undo(admin, second.draftId)).toMatchObject({ kind: 'refused' });
  });

  it('points out the date it chose when the words could mean more than one day', async () => {
    const { w } = await seeded();

    const change = await proposed(
      w,
      ask('tasks.change', { overdue: true, set: { due: '2027-07-09' } }, 'Next Friday.'),
    );

    expect(change.items[0]?.note).toBe('Read as Fri 9 Jul. Check that is the day you meant.');
  });

  it('never sends the model a task title that mentions a child, a refusal or an earlier proposal included', async () => {
    const { w, admin, board } = await seeded();
    const columnId = board.columns[0].id;
    for (const title of ['Meds for [child]', 'Meds list']) {
      await w.kanban.createTask(admin, board.id, { columnId, title, due: '2027-06-28' });
    }
    const hidden = (await w.kanban.listTasks(admin, board.id)).find(t => t.title === 'Meds for [child]');
    await w.kanban.addChildMention(admin, hidden!.id, CAMPER_ADA);

    const first = await w.assistant.chats.send(
      admin,
      null,
      ask('tasks.change', { tasks: ['Meds'], set: { due: '2027-07-09' } }, 'Move the meds task.'),
    );
    await w.assistant.chats.send(admin, first.chatId, MOVE);
    await w.assistant.chats.send(admin, first.chatId, ask('tasks.list', {}, 'What is left?'));

    expect(first.outcome).toMatchObject({ kind: 'refused' });
    expect(JSON.stringify(w.model.requests)).not.toContain('Meds for');
  });

  it('keeps no name in the draft or the audit rows', async () => {
    const { w } = await seeded();
    await proposed(w, MOVE);

    expect(w.store.drafts[0]?.args).toEqual({});
    expect(JSON.stringify(w.store.auditRows.at(-1)?.data)).not.toContain('Book the bus');
  });
});

describe('a run', () => {
  it('saves one step per item, carries on past one that fails, and reads the same when reopened', async () => {
    const { w, admin, late, later } = await seeded();
    const change = await proposed(w, MOVE);
    await w.kanban.updateTask(admin, late.id, { expectedVersion: late.version, due: '2027-08-01' });

    const outcome = await w.assistant.changes.apply(admin, change.draftId, [late.id, later.id]);
    const reread = await w.assistant.changes.progress(admin, change.draftId);

    expect(reread).toEqual(outcome.kind === 'applied' ? outcome.run : null);
    expect(reread).toMatchObject({ state: 'partial', steps: [{ state: 'failed', skipped: true }, { state: 'done' }] });
  });

  it('stops before the next step and says what was not saved', async () => {
    const { w, admin, late, later, due } = await seeded();
    const change = await proposed(w, MOVE);
    const save = w.store.saveRun.bind(w.store);
    w.store.saveRun = async (caller, id, run) => {
      await save(caller, id, run);
      // Stop is asked for while the first step is running.
      if ((run as { steps: Array<{ state: string }> }).steps[0]?.state === 'running') {
        await w.assistant.changes.stop(admin, id);
      }
    };

    const outcome = await w.assistant.changes.apply(admin, change.draftId, [late.id, later.id]);

    expect(outcome).toMatchObject({ run: { state: 'stopped', steps: [{ state: 'done' }, { state: 'waiting' }] } });
    expect(await due()).toMatchObject({ 'Book the bus': '2027-07-10', 'Order hats': '2027-06-29' });
  });

  it('shows a run the server never finished as partly done, with the step in doubt', async () => {
    const { w, admin, late } = await seeded();
    const change = await proposed(w, MOVE);
    await w.assistant.changes.apply(admin, change.draftId, [late.id]);
    const draft = w.store.drafts.find(d => d.id === change.draftId)!;
    draft.run = { ...draft.run, state: 'applying', steps: [{ key: late.id, label: 'x', state: 'running' }] };

    w.clock.at = new Date(w.clock.at.getTime() + 3 * 60_000);
    const seen = await w.assistant.changes.progress(admin, change.draftId);

    expect(seen).toMatchObject({ state: 'partial', steps: [{ state: 'failed' }] });
  });

  it('is read and stopped by its own person only', async () => {
    const { w, admin, late } = await seeded();
    const change = await proposed(w, MOVE);
    await w.assistant.changes.apply(admin, change.draftId, [late.id]);
    const other = w.actorFor('admin', 'another');

    expect(await w.assistant.changes.progress(other, change.draftId)).toBeNull();
    expect(await w.assistant.changes.stop(other, change.draftId)).toBe(false);
  });
});

describe('the change tools', () => {
  it('are offered where the older write tools are switched off, as in the app', () => {
    const offered = describeTools({ writes: false, actor: world().actorFor('admin') }).map(t => t.name);

    expect(offered).toContain('tasks.create');
    expect(offered).not.toContain('task.move');
  });
});

describe('the camp switches', () => {
  it('leaves changes off until switched on, and checks again when Apply is pressed', async () => {
    const { w, admin, late, due } = await seeded();
    const change = await proposed(w, MOVE);
    await w.assistant.setSwitches(admin, { 'projects.change': false });
    w.model.requests.length = 0;

    const asked = await w.assistant.ask(admin, MOVE);
    const offered = w.model.requests[0]?.tools.map(t => t.name) ?? [];
    const applied = await w.assistant.changes.apply(admin, change.draftId, [late.id]);

    expect(offered).toContain('tasks.create');
    expect(offered).not.toContain('tasks.change');
    expect(asked).toMatchObject({ kind: 'refused' });
    expect(applied).toMatchObject({ kind: 'refused' });
    expect((await due())['Book the bus']).toBe('2027-06-28');
  });

  it('opens on the subject of the page the panel is beside', async () => {
    const w = world();
    await turnOn(w);
    const admin = w.actorFor('admin');

    const projects = await w.assistant.start(admin, '24h', { area: 'projects' });
    const sessions = await w.assistant.start(admin, '24h', { area: 'sessions' });

    expect(projects?.cards).toEqual([]);
    expect(projects?.placeholder).toBe('Ask about your projects');
    expect(projects?.chips.map(chip => chip.label)).toEqual(['Due and overdue', 'Open tasks', 'Add a task']);
    expect(sessions?.chips.map(chip => chip.label)).toContain('New session');
    expect(sessions?.chips.map(chip => chip.label)).not.toContain('Open tasks');
  });

  it('takes a whole area away, the start screen and a new session included', async () => {
    const { w, admin } = await seeded();
    await w.assistant.setSwitches(admin, { 'projects.read': false, 'sessions.create': false });
    w.model.requests.length = 0;

    await w.assistant.ask(admin, ask('tasks.list', {}));
    const start = await w.assistant.start(admin);

    expect(w.model.requests[0]?.tools.map(t => t.name)).not.toContain('tasks.list');
    expect(JSON.stringify(start)).not.toMatch(/tasks? due|overdue|"Tasks"/);
    expect((await w.assistant.capabilities(admin)).canCreate).toBe(false);
  });

  it('is changed only by someone who may change the camp', async () => {
    const w = world();

    await expect(w.assistant.setSwitches(w.actorFor('staff'), { 'projects.change': true })).rejects.toThrow();
  });
});

describe('tools by role', () => {
  it('leaves a tool the person lacks out of the request, and refuses a direct call', async () => {
    const { w, board } = await seeded();
    const teacher = { ...w.actorFor('viewer', 'teacher'), instructor: true };
    w.model.requests.length = 0;

    const outcome = await w.assistant.ask(teacher, ask('tasks.change', { overdue: true, set: { due: null } }));
    const offered = w.model.requests[0]?.tools.map(t => t.name) ?? [];

    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(offered).toContain('classes.list');
    for (const name of ['tasks.change', 'tasks.list', 'people.staff', 'session.propose', 'instructors.list']) {
      expect(offered).not.toContain(name);
    }
    // No board access: no task data by any route, the empty screen included.
    const read = await w.assistant.ask(teacher, ask('tasks.list', { boardId: board.id }));
    expect(read).toMatchObject({ kind: 'refused' });
    expect(JSON.stringify([read, await w.assistant.start(teacher), w.model.requests])).not.toContain('Book the bus');
  });

  it('offers staff the reads and no changes', async () => {
    const w = world();
    const offered = describeTools({ actor: w.actorFor('staff') }).map(t => t.name);

    expect(offered).toContain('tasks.due');
    expect(offered).not.toContain('tasks.change');
  });

  it('counts the start screen on the server, from the tools the person may use', async () => {
    const { w, admin } = await seeded();

    const start = await w.assistant.start(admin);

    expect(start?.cards.map(c => c.title)).toEqual([
      'Set something up',
      'Find something out',
      'Sort out what needs you',
    ]);
    expect(start?.cards[2]?.body).toBe('2 tasks due.');
    expect(start?.bubble).toBe('1 thing needs you today. Want to start there?');
    expect(start?.chips[0]?.label).toBe('New session');
  });
});
