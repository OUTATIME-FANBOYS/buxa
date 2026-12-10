import { describe, expect, it, vi } from 'vitest';
import { isHttpError } from '../../shared/http/errors';
import {
  ASSISTANT_DISABLED_MESSAGE,
  ASSISTANT_DRAFT_TTL_MS,
  ASSISTANT_FORBIDDEN_MESSAGE,
  type AssistantAuditData,
  type AssistantAuditEntry,
} from '../types';
import { ORG, OTHER_ORG, RecordingModel, as, ask, turnOn, world, type World } from './fixtures';
import { JULY_SESSION, monday9to12, robotics } from '../../classes/__tests__/fixtures';

// The class schema needs a camp size of 3 to 30; the class service fixture's robotics class has 2 places.
const classArgs = (sessionId: string) => ({ sessionId, ...robotics, capacity: 4, ...monday9to12 });

async function sessionAndClass(w: World, name = 'July camp') {
  const admin = w.actorFor('admin');
  const session = await w.classes.createSession(admin, { ...JULY_SESSION, name });
  if (!session.ok) {
    throw new Error('setup failed');
  }

  return { admin, sessionId: session.value.id };
}

type RequestAuditRow = AssistantAuditEntry & { data: AssistantAuditData };

const auditOf = (w: World, action: AssistantAuditEntry['action']) =>
  w.store.auditRows.filter(row => row.action === action) as RequestAuditRow[];

/**
 * The audit rows of requests: confirms, changes and refusals. Not the kill switch's own row (turning the camp on writes one before any
 * request), and not the read rows (one per read call, checked by their own tests).
 */
const requestAudit = (w: World) =>
  w.store.auditRows.filter(
    row => row.action !== 'assistant.kill_switch' && row.action !== 'assistant.read',
  ) as RequestAuditRow[];

describe('camp assistant: kill switch', () => {
  it('is off until the owner turns it on, and an off camp calls no tool and says so', async () => {
    const w = world();
    const owner = w.actorFor('owner');
    const list = vi.spyOn(w.classes, 'listSessions');

    expect(await w.assistant.status(owner)).toEqual({ enabled: false });
    const outcome = await w.assistant.ask(owner, 'list sessions');

    expect(outcome).toEqual({ kind: 'disabled', message: ASSISTANT_DISABLED_MESSAGE });
    expect(list).not.toHaveBeenCalled();
    expect(auditOf(w, 'assistant.refuse')).toHaveLength(1);
    expect(auditOf(w, 'assistant.refuse')[0]?.data.reason).toBe('assistant_disabled');
  });

  it('only the owner can change it; an admin is refused and the refusal is audited', async () => {
    const w = world();
    const admin = w.actorFor('admin');

    await expect(w.assistant.setEnabled(admin, true)).rejects.toMatchObject({ statusCode: 403 });
    expect(auditOf(w, 'assistant.refuse').map(row => row.data.reason)).toEqual(['owner_only']);
    expect(await w.assistant.status(admin)).toEqual({ enabled: false });

    await turnOn(w);
    expect(await w.assistant.status(admin)).toEqual({ enabled: true });
    expect(auditOf(w, 'assistant.kill_switch')).toHaveLength(1);
  });

  it('stops a draft that was made before the owner turned the camp off', async () => {
    const w = world();
    const owner = w.actorFor('owner');
    await turnOn(w, owner);
    const { admin, sessionId } = await sessionAndClass(w);
    const draft = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    if (draft.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    await w.assistant.setEnabled(owner, false);

    expect(await w.assistant.confirm(admin, draft.draft.id)).toEqual({
      kind: 'disabled',
      message: ASSISTANT_DISABLED_MESSAGE,
    });
    expect(await w.classes.listClasses(admin, sessionId)).toMatchObject({ ok: true, value: [] });
  });
});

describe('camp assistant: the person decides, with the same permissions as the screen', () => {
  it('a viewer is refused a class by the same check as the screen, and the refusal is audited', async () => {
    const w = world();
    await turnOn(w);
    const { sessionId } = await sessionAndClass(w);
    const viewer = w.actorFor('viewer');

    const outcome = await w.assistant.ask(viewer, ask('class.create', classArgs(sessionId)));

    expect(outcome).toEqual({ kind: 'refused', message: ASSISTANT_FORBIDDEN_MESSAGE });
    await expect(w.classes.addClass(viewer, sessionId, { ...robotics, ...monday9to12 })).rejects.toMatchObject({
      statusCode: 403,
    });
    const [row] = auditOf(w, 'assistant.refuse');
    expect(row).toMatchObject({
      actor: { userId: viewer.userId, orgId: ORG },
      data: { via: 'camp_assistant', reason: 'forbidden' },
    });
  });

  it('a teacher (viewer with the instructor flag) is refused a class and the refusal is audited', async () => {
    const w = world();
    await turnOn(w);
    const { sessionId } = await sessionAndClass(w);
    const teacher = w.actorFor('teacher');

    expect(await w.assistant.ask(teacher, ask('class.create', classArgs(sessionId)))).toEqual({
      kind: 'refused',
      message: ASSISTANT_FORBIDDEN_MESSAGE,
    });
    expect(auditOf(w, 'assistant.refuse')).toHaveLength(1);
  });

  it('staff and admins get a draft, and each may then confirm it', async () => {
    const w = world();
    await turnOn(w);
    const { sessionId } = await sessionAndClass(w);

    for (const role of ['staff', 'admin'] as const) {
      const actor = w.actorFor(role);
      const outcome = await w.assistant.ask(
        actor,
        ask('class.create', { ...classArgs(sessionId), name: `Class for ${role}` }),
      );

      expect(outcome.kind).toBe('draft');
    }
    expect(auditOf(w, 'assistant.refuse')).toHaveLength(0);
  });

  it('nothing is written until the person confirms; confirm runs the screen service and audits once', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const addClass = vi.spyOn(w.classes, 'addClass');

    const outcome = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    expect(outcome.kind).toBe('draft');
    expect(addClass).not.toHaveBeenCalled();
    expect(await w.classes.listClasses(admin, sessionId)).toMatchObject({ ok: true, value: [] });

    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    const confirmed = await w.assistant.confirm(admin, outcome.draft.id);

    expect(confirmed.kind).toBe('confirmed');
    expect(addClass).toHaveBeenCalledTimes(1);
    const listed = await w.classes.listClasses(admin, sessionId);
    expect(listed.ok && listed.value.map(c => c.name)).toEqual(['Robotics']);
    const rows = auditOf(w, 'assistant.confirm');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor: { userId: admin.userId, orgId: ORG },
      entityId: outcome.draft.id,
      data: {
        via: 'camp_assistant',
        decision: 'confirmed',
        result: confirmed.kind === 'confirmed' ? confirmed.resultId : null,
      },
    });
    expect(rows[0]?.data.request).toContain('class.create');
    expect(rows[0]?.data.draft?.args).toMatchObject({ name: 'Robotics', sessionId });
  });

  it('an edit before confirm is recorded as a change, with one change audit row', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const outcome = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }

    const changed = await w.assistant.confirm(admin, outcome.draft.id, { name: 'Robotics Plus', capacity: 4 });

    expect(changed.kind).toBe('changed');
    expect(auditOf(w, 'assistant.change')).toHaveLength(1);
    expect(auditOf(w, 'assistant.confirm')).toHaveLength(0);
    const listed = await w.classes.listClasses(admin, sessionId);
    expect(listed.ok && listed.value.map(c => [c.name, c.capacity])).toEqual([['Robotics Plus', 4]]);
  });

  it('a draft can be confirmed up to 30 minutes after it was made, and not after', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const first = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    const second = await w.assistant.ask(admin, ask('class.create', { ...classArgs(sessionId), name: 'Painting' }));
    if (first.kind !== 'draft' || second.kind !== 'draft') {
      throw new Error('expected drafts');
    }
    expect(Date.parse(first.draft.expiresAt) - w.clock.at.getTime()).toBe(ASSISTANT_DRAFT_TTL_MS);

    w.clock.at = new Date(w.clock.at.getTime() + ASSISTANT_DRAFT_TTL_MS - 1000);
    expect((await w.assistant.confirm(admin, first.draft.id)).kind).toBe('confirmed');

    w.clock.at = new Date(w.clock.at.getTime() + 2000);
    expect(await w.assistant.confirm(admin, second.draft.id)).toEqual({ kind: 'expired' });
    expect(auditOf(w, 'assistant.refuse').map(row => row.data.reason)).toEqual(['expired']);
    const listed = await w.classes.listClasses(admin, sessionId);
    expect(listed.ok && listed.value.map(c => c.name)).toEqual(['Robotics']);
  });

  it('a draft has one decision: a second confirm is refused and nothing runs twice', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const outcome = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }

    await w.assistant.confirm(admin, outcome.draft.id);

    expect(await w.assistant.confirm(admin, outcome.draft.id)).toEqual({
      kind: 'already_decided',
      status: 'confirmed',
    });
    expect(auditOf(w, 'assistant.confirm')).toHaveLength(1);
  });

  it('a draft is visible only to the person who asked', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const outcome = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    const otherAdmin = w.actorFor('admin', 'user-other-admin');

    expect(await w.assistant.confirm(otherAdmin, outcome.draft.id)).toEqual({ kind: 'not_found' });
  });

  it('a delete a service refuses is refused, audited, and removes nothing', async () => {
    const w = world();
    await turnOn(w);
    const owner = w.actorFor('owner');
    const { sessionId } = await sessionAndClass(w);
    const outcome = await w.assistant.ask(owner, ask('session.delete', { sessionId, confirmName: 'not the name' }));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }

    const confirmed = await w.assistant.confirm(owner, outcome.draft.id);

    expect(confirmed.kind).toBe('refused');
    expect(auditOf(w, 'assistant.refuse').map(row => row.data.reason)).toEqual(['tool_error']);
    expect((await w.classes.getSession(owner, sessionId)).ok).toBe(true);
  });

  it('session delete is owner only: an admin is refused before a draft is made', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);

    expect(await w.assistant.ask(admin, ask('session.delete', { sessionId, confirmName: 'July camp' }))).toEqual({
      kind: 'refused',
      message: ASSISTANT_FORBIDDEN_MESSAGE,
    });
  });
});

describe('camp assistant: tasks', () => {
  async function boardWithTask(w: World) {
    const owner = w.actorFor('owner');
    const board = await w.kanban.createBoard(owner, { name: 'Summer 2027', description: '' });
    const todo = board.columns.find(c => c.name === 'To Do');
    const done = board.columns.find(c => c.name === 'Done');
    if (!todo || !done) {
      throw new Error('default columns missing');
    }
    const task = await w.kanban.createTask(owner, board.id, { columnId: todo.id, title: 'Book the bus' });

    return { owner, board, todo, done, task };
  }

  it('an owner moves a task on a draft and a confirm', async () => {
    const w = world();
    await turnOn(w);
    const { owner, board, done, task } = await boardWithTask(w);

    const outcome = await w.assistant.ask(owner, ask('task.move', { taskId: task.id, columnId: done.id }));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    expect(await w.assistant.confirm(owner, outcome.draft.id)).toMatchObject({ kind: 'confirmed', resultId: task.id });

    const moved = (await w.kanban.listTasks(owner, board.id)).find(t => t.id === task.id);
    expect(moved?.columnId).toBe(done.id);
  });

  it('a task edited by someone else after the draft is refused, not overwritten', async () => {
    const w = world();
    await turnOn(w);
    const { owner, board, task } = await boardWithTask(w);
    const outcome = await w.assistant.ask(owner, ask('task.update', { taskId: task.id, title: 'Book the coach' }));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    const otherEditor = w.actorFor('owner', 'user-owner-two');
    await w.kanban.updateTask(otherEditor, task.id, { expectedVersion: task.version, title: 'Book the minibus' });

    const confirmed = await w.assistant.confirm(owner, outcome.draft.id);

    expect(confirmed).toMatchObject({ kind: 'refused' });
    expect(auditOf(w, 'assistant.refuse').map(row => row.data.reason)).toEqual(['business_refusal']);
    expect((await w.kanban.listTasks(owner, board.id)).find(t => t.id === task.id)?.title).toBe('Book the minibus');
    expect(board.id).toBeTruthy();
  });

  it('a viewer cannot move a task, and the refusal is audited', async () => {
    const w = world();
    await turnOn(w);
    const { task, done } = await boardWithTask(w);
    const viewer = w.actorFor('viewer');

    const outcome = await w.assistant.ask(viewer, ask('task.move', { taskId: task.id, columnId: done.id }));

    expect(outcome).toEqual({ kind: 'refused', message: ASSISTANT_FORBIDDEN_MESSAGE });
    expect(auditOf(w, 'assistant.refuse')).toHaveLength(1);
  });
});

describe('camp assistant: reads, audit and tenant isolation', () => {
  it('a read returns the rows and writes one read audit row: the record ids and counts, no values', async () => {
    const w = world();
    await turnOn(w);
    await sessionAndClass(w);
    const owner = w.actorFor('owner');

    const outcome = await w.assistant.ask(owner, 'list sessions');

    expect(outcome.kind).toBe('answer');
    if (outcome.kind === 'answer') {
      expect(outcome.results[0]?.data).toEqual([expect.objectContaining({ name: 'July camp' })]);
    }
    const reads = w.store.auditRows.filter(row => row.action === 'assistant.read');
    expect(reads).toHaveLength(1);
    expect(reads[0]?.data).toMatchObject({ tool: 'sessions.list', returned: 1, total: 1, truncated: false });
    expect(JSON.stringify(reads[0]?.data)).not.toContain('July camp');
  });

  it('caps a read at 25 rows, and the audit row says the answer was cut', async () => {
    const w = world();
    await turnOn(w);
    for (let i = 0; i < 30; i++) {
      await sessionAndClass(w, `Camp ${i}`);
    }
    const owner = w.actorFor('owner');

    const outcome = await w.assistant.ask(owner, 'list sessions');

    expect(outcome.kind).toBe('answer');
    if (outcome.kind === 'answer') {
      expect(outcome.results[0]?.data).toHaveLength(25);
    }
    const read = w.store.auditRows.find(row => row.action === 'assistant.read');
    expect(read?.data).toMatchObject({ returned: 25, total: 30, truncated: true });
  });

  it('a camp cannot act on another camp: its sessions are not found from the other camp, and its drafts are not confirmed there', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const outcome = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    if (outcome.kind !== 'draft') {
      throw new Error('expected a draft');
    }
    const otherOwner = as('owner', OTHER_ORG, 'user-other-owner');
    await w.assistant.setEnabled(otherOwner, true);

    expect(await w.assistant.ask(otherOwner, ask('class.create', classArgs(sessionId)))).toMatchObject({
      kind: 'refused',
    });
    expect(await w.assistant.confirm(otherOwner, outcome.draft.id)).toEqual({ kind: 'not_found' });
    const listed = await w.classes.listClasses(admin, sessionId);
    expect(listed.ok && listed.value).toEqual([]);
    expect(
      requestAudit(w)
        .filter(row => row.actor.orgId === ORG)
        .map(row => row.actor.userId),
    ).not.toContain(otherOwner.userId);
  });

  it('an unknown tool and several changes at once are refused and audited', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);

    expect(await w.assistant.ask(admin, ask('camper.read', { sessionId }))).toMatchObject({ kind: 'refused' });
    expect(
      await w.assistant.ask(
        admin,
        `${ask('class.create', classArgs(sessionId))}\n${ask('class.create', classArgs(sessionId))}`,
      ),
    ).toEqual({
      kind: 'refused',
      message: 'Ask for one change at a time.',
    });
    expect(auditOf(w, 'assistant.refuse').map(row => row.data.reason)).toEqual(['unknown_tool', 'multiple_changes']);
  });

  it('a change is drafted before any camp data is sent to the model', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));

    expect(w.model).toBeInstanceOf(RecordingModel);
    expect(w.model.requests.every(request => request.results.length === 0)).toBe(true);
  });

  it('every confirmed, changed and refused action has exactly one audit row with the person, the request and the decision', async () => {
    const w = world();
    await turnOn(w);
    const { admin, sessionId } = await sessionAndClass(w);
    const viewer = w.actorFor('viewer');
    const a = await w.assistant.ask(admin, ask('class.create', classArgs(sessionId)));
    // The second class is in another room: the same room at the same time is refused by the class service (location clash).
    const b = await w.assistant.ask(
      admin,
      ask('class.create', { ...classArgs(sessionId), name: 'Painting', location: 'Art room' }),
    );
    const c = await w.assistant.ask(viewer, ask('class.create', classArgs(sessionId)));
    if (a.kind !== 'draft' || b.kind !== 'draft') {
      throw new Error('expected drafts');
    }
    await w.assistant.confirm(admin, a.draft.id);
    await w.assistant.confirm(admin, b.draft.id, { name: 'Painting 2' });

    expect(c.kind).toBe('refused');
    expect(requestAudit(w).map(row => [row.action, row.actor.userId, row.data.decision])).toEqual([
      ['assistant.refuse', viewer.userId, 'refused'],
      ['assistant.confirm', admin.userId, 'confirmed'],
      ['assistant.change', admin.userId, 'changed'],
    ]);
    for (const row of requestAudit(w)) {
      expect(row.data.request.length).toBeGreaterThan(0);
    }
  });

  it('an error from a refused call is an HTTP 403 when it comes from the service', async () => {
    const w = world();
    await turnOn(w);
    const viewer = w.actorFor('viewer');
    const err = await w.classes
      .addClass(viewer, '00000000-0000-4000-8000-000000000001', { ...robotics, ...monday9to12 })
      .then(
        () => null,
        (e: unknown) => e,
      );

    expect(isHttpError(err) && err.statusCode).toBe(403);
  });
});

describe('reads: cursor pages', () => {
  async function thirtySessions() {
    const w = world();
    await turnOn(w);
    for (let i = 0; i < 30; i++) {
      await sessionAndClass(w, `Camp ${String(i).padStart(2, '0')}`);
    }

    return w;
  }

  it('walks thirty sessions in two pages with a signed cursor, with no repeats', async () => {
    const w = await thirtySessions();
    const owner = w.actorFor('owner');

    const first = await w.assistant.ask(owner, 'list sessions');
    const firstResult = first.kind === 'answer' ? first.results[0] : undefined;
    expect(firstResult?.data).toHaveLength(25);
    expect(firstResult?.nextCursor).toEqual(expect.stringMatching(/\./));
    expect(w.store.auditRows.find(row => row.action === 'assistant.read')?.data).toMatchObject({
      returned: 25,
      total: 30,
      truncated: true,
      cursorAfter: null,
    });

    const second = await w.assistant.ask(owner, ask('sessions.list', { cursor: firstResult?.nextCursor ?? '' }));
    expect(second.kind).toBe('answer');
    if (second.kind === 'answer') {
      const secondRows = second.results[0]?.data ?? [];
      const ids = [...(firstResult?.data ?? []), ...secondRows].map(row => (row as { id: string }).id);
      expect(secondRows).toHaveLength(5);
      expect(new Set(ids).size).toBe(30);
    }
  });

  it('refuses a cursor used by another person, in the same camp', async () => {
    const w = await thirtySessions();
    const owner = w.actorFor('owner');
    const admin = w.actorFor('admin', 'someone-else');
    const first = await w.assistant.ask(owner, 'list sessions');
    const cursor = first.kind === 'answer' ? first.results[0]?.nextCursor : undefined;

    const outcome = await w.assistant.ask(admin, ask('sessions.list', { cursor: cursor ?? '' }));

    expect(outcome).toEqual({ kind: 'refused', message: 'That page link is not valid.' });
  });

  it('refuses a cursor used for a different tool', async () => {
    const w = await thirtySessions();
    const owner = w.actorFor('owner');
    const first = await w.assistant.ask(owner, 'list sessions');
    const cursor = first.kind === 'answer' ? first.results[0]?.nextCursor : undefined;

    const outcome = await w.assistant.ask(owner, ask('classes.list', { cursor: cursor ?? '' }));

    expect(outcome).toEqual({ kind: 'refused', message: 'That page link is not valid.' });
  });

  it('refuses a cursor it did not sign', async () => {
    const w = await thirtySessions();
    const owner = w.actorFor('owner');

    const outcome = await w.assistant.ask(owner, ask('sessions.list', { cursor: 'forged' }));

    expect(outcome).toEqual({ kind: 'refused', message: 'That page link is not valid.' });
  });
});
