import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import type { Board, Task } from '@buxa/contracts';
import { createKanbanService, type KanbanService } from './KanbanService';
import { InMemoryKanbanRepository } from './InMemoryKanbanRepository';
import { HIDDEN_DESCRIPTION, HIDDEN_SUBTASK, HIDDEN_TITLE, presentTask } from './presentTask';

// Camper mentions through the service, the way the board and the assistant reach them. The rule itself is in libs/domain
// (childData.ts) and its role matrix is in libs/domain/test/childData.test.ts. This file checks that every task the service
// returns follows that rule, and that a mention can be made without the UI.

const forbidden = { statusCode: 403 };

function setUp() {
  const repo = new InMemoryKanbanRepository();
  const service: KanbanService = createKanbanService({ repo });
  const orgId = randomUUID();
  const actorFor = (role: Role): Actor => {
    const userId = randomUUID();
    repo.addMember(orgId, userId, role);

    return { userId, orgId, role };
  };
  const owner = actorFor('owner');

  return { repo, service, owner, actorFor };
}

type World = ReturnType<typeof setUp>;

/** A board with a To Do column and one task named 'Swim lesson pickup', made by the owner. */
async function seededTask(w: World): Promise<{ board: Board; task: Task; mia: string }> {
  const board = await w.service.createBoard(w.owner, { name: 'Summer 2027', description: '' });
  const todo = board.columns.find(c => c.name === 'To Do');
  if (!todo) {
    throw new Error('default columns missing');
  }
  const task = await w.service.createTask(w.owner, board.id, {
    columnId: todo.id,
    title: 'Swim lesson pickup',
    description: 'Mia Park collects at 4pm.',
  });
  const mia = randomUUID();
  w.repo.nameCamper(mia, 'Mia Park');

  return { board, task, mia };
}

/** A new login of this role, added to the board's project so it can read the board (staff and viewers need project membership). */
async function joined(w: World, boardId: string, role: Role): Promise<Actor> {
  const actor = w.actorFor(role);
  await w.service.addProjectMember(w.owner, boardId, { personId: actor.userId });

  return actor;
}

describe('a task that names a camper, seen by each role', () => {
  it('a task with no camper mention reads in full for every role', async () => {
    const w = setUp();
    const { board, task } = await seededTask(w);
    const viewer = await joined(w, task.boardId, 'viewer');

    const [seen] = (await w.service.listTasks(viewer, board.id)).filter(t => t.id === task.id);

    expect(seen).toMatchObject({
      title: 'Swim lesson pickup',
      mentionsCamper: false,
      childTextHidden: false,
      childMentions: [],
    });
  });

  it('a viewer sees the text replaced with the camper note and no names', async () => {
    const w = setUp();
    const { board, task, mia } = await seededTask(w);
    await w.service.addChildMention(w.owner, task.id, mia);
    const viewer = await joined(w, task.boardId, 'viewer');

    const [seen] = (await w.service.listTasks(viewer, board.id)).filter(t => t.id === task.id);

    expect(seen).toMatchObject({
      title: HIDDEN_TITLE,
      description: HIDDEN_DESCRIPTION,
      mentionsCamper: true,
      childTextHidden: true,
      childMentions: [],
    });
    expect(JSON.stringify(seen)).not.toContain('Mia Park');
    expect(JSON.stringify(seen)).not.toContain('Swim lesson pickup');
  });

  it('staff, admin and owner see the text and the names', async () => {
    const w = setUp();
    const { board, task, mia } = await seededTask(w);
    await w.service.addChildMention(w.owner, task.id, mia);

    for (const role of ['staff', 'admin', 'owner'] as const) {
      const actor = role === 'owner' ? w.owner : await joined(w, task.boardId, role);
      const [seen] = (await w.service.listTasks(actor, board.id)).filter(t => t.id === task.id);

      expect(seen, role).toMatchObject({
        title: 'Swim lesson pickup',
        childTextHidden: false,
        mentionsCamper: true,
        childMentions: [{ personId: mia, name: 'Mia Park' }],
      });
    }
  });

  it('hiding the text leaves the task itself: status, priority and column are as stored', async () => {
    const w = setUp();
    const { board, task, mia } = await seededTask(w);
    await w.service.addChildMention(w.owner, task.id, mia);
    const viewer = await joined(w, task.boardId, 'viewer');

    const [seen] = (await w.service.listTasks(viewer, board.id)).filter(t => t.id === task.id);

    expect(seen).toMatchObject({ id: task.id, columnId: task.columnId, priority: task.priority, archived: false });
  });

  it('hides subtask titles and comments for a viewer, and keeps the subtask itself', async () => {
    const w = setUp();
    const { board, task, mia } = await seededTask(w);
    await w.service.addSubtask(w.owner, task.id, { title: 'Ask Mia about the bus' });
    await w.service.addComment(w.owner, task.id, { body: 'Mia is allergic to bees' });
    await w.service.addChildMention(w.owner, task.id, mia);
    const viewer = await joined(w, task.boardId, 'viewer');

    const [seen] = (await w.service.listTasks(viewer, board.id)).filter(t => t.id === task.id);

    expect(seen?.subtasks).toEqual([expect.objectContaining({ title: HIDDEN_SUBTASK, done: false })]);
    expect(seen?.comments).toEqual([]);
  });
});

describe('the camper mention itself', () => {
  it('a viewer cannot add or remove a mention', async () => {
    const w = setUp();
    const { task, mia } = await seededTask(w);
    const viewer = await joined(w, task.boardId, 'viewer');

    await expect(w.service.addChildMention(viewer, task.id, mia)).rejects.toMatchObject(forbidden);
    await expect(w.service.removeChildMention(viewer, task.id, mia)).rejects.toMatchObject(forbidden);
  });

  it('adding the same camper twice lists them once, and removing takes the flag away', async () => {
    const w = setUp();
    const { board, task, mia } = await seededTask(w);
    const staff = await joined(w, task.boardId, 'staff');

    await w.service.addChildMention(staff, task.id, mia);
    await w.service.addChildMention(staff, task.id, mia);
    const [once] = (await w.service.listTasks(staff, board.id)).filter(t => t.id === task.id);
    expect(once?.childMentions).toHaveLength(1);

    await w.service.removeChildMention(staff, task.id, mia);
    const [cleared] = (await w.service.listTasks(staff, board.id)).filter(t => t.id === task.id);
    expect(cleared).toMatchObject({ mentionsCamper: false, childTextHidden: false, title: 'Swim lesson pickup' });
  });

  it('a write response that carries the task is presented too: a conflict shows a viewer no text', async () => {
    // A conflict hands back the stored task. The service presents it for the person who asked, so a viewer-level view must not
    // carry the text. presentTask is the function every path uses; this checks it directly for a viewer.
    const stored: Task = {
      id: randomUUID(),
      version: 2,
      boardId: randomUUID(),
      columnId: randomUUID(),
      title: 'Mia Park, 4pm',
      description: 'Mia Park collects.',
      priority: 'medium',
      assigneeId: null,
      start: null,
      due: null,
      archived: false,
      completedAt: null,
      createdAt: '2026-01-02T00:00:00.000Z',
      createdBy: null,
      subtasks: [],
      comments: [],
      mentionsCamper: false,
      childTextHidden: false,
      childMentions: [],
    };
    const mentions = [{ taskId: stored.id, personId: randomUUID(), name: 'Mia Park' }];
    const viewer: Actor = { userId: randomUUID(), orgId: randomUUID(), role: 'viewer' };

    const seen = presentTask(viewer, stored, mentions);

    expect(seen).toMatchObject({ title: HIDDEN_TITLE, description: HIDDEN_DESCRIPTION, childTextHidden: true });
    expect(JSON.stringify(seen)).not.toContain('Mia Park');
  });
});
