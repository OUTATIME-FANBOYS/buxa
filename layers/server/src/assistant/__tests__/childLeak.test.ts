import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '@buxa/domain';
import { HIDDEN_TITLE } from '../../kanban/presentTask';
import { buildModelRequest } from '../requestBuilder';
import { ask, turnOn, world, type World } from './fixtures';

/**
 * The leak test (docs/assistant-privacy.md, "Leak test"). Real service output goes through the assistant and through the request
 * builder, and every request a model would receive is searched for the text that must never leave the app: task descriptions,
 * comments, subtask titles, camper names, and the title of a task that names a camper. The model is never called for real in this
 * phase; the recording model captures exactly what a provider would receive.
 */

const CHILD = 'Mia Park';
const CHILD_TITLE = 'Mia pickup at the gate';
const CHILD_DESCRIPTION = 'Mia Park collects at 4pm and is allergic to bees';
const CHILD_SUBTASK = 'Ask Mia about the bus';
const CHILD_COMMENT = 'Mia has a severe bee allergy';

const PLAIN_TITLE = 'Book the bus';
const PLAIN_DESCRIPTION = 'Call the coach company about the Tuesday trip';
const PLAIN_SUBTASK = 'Get a quote from Harbour Coaches';
const PLAIN_COMMENT = 'Quote is due on Friday';

/** Text that must not appear in anything a model is sent, whatever the person's role. */
const NEVER_SENT = [
  CHILD,
  'Mia',
  CHILD_DESCRIPTION,
  CHILD_SUBTASK,
  CHILD_COMMENT,
  CHILD_TITLE,
  PLAIN_DESCRIPTION,
  PLAIN_SUBTASK,
  PLAIN_COMMENT,
];

/** Shared setup: a project with a child-linked task and a plain task, each with a description, a subtask and a comment. */
async function seeded(w: World) {
  const owner = w.actorFor('owner');
  const board = await w.kanban.createBoard(owner, { name: 'Summer 2027', description: '' });
  const todo = board.columns.find(c => c.name === 'To Do');
  if (!todo) {
    throw new Error('default columns missing');
  }
  const childTask = await w.kanban.createTask(owner, board.id, {
    columnId: todo.id,
    title: CHILD_TITLE,
    description: CHILD_DESCRIPTION,
  });
  const plainTask = await w.kanban.createTask(owner, board.id, {
    columnId: todo.id,
    title: PLAIN_TITLE,
    description: PLAIN_DESCRIPTION,
  });
  for (const task of [childTask, plainTask]) {
    await w.kanban.addComment(owner, task.id, { body: task === childTask ? CHILD_COMMENT : PLAIN_COMMENT });
  }
  await w.kanban.addSubtask(owner, childTask.id, { title: CHILD_SUBTASK });
  await w.kanban.addSubtask(owner, plainTask.id, { title: PLAIN_SUBTASK });

  const mia = randomUUID();
  w.kanbanRepo.nameCamper(mia, CHILD);
  await w.kanban.addChildMention(owner, childTask.id, mia);

  return { owner, board, childTask, plainTask };
}

/** A login of this role, added to the project so it can read the board. */
async function joined(w: World, owner: Actor, boardId: string, role: Role | 'teacher'): Promise<Actor> {
  const actor = w.actorFor(role, randomUUID());
  await w.kanban.addProjectMember(owner, boardId, { personId: actor.userId });

  return actor;
}

/** Every string a model received, joined: the request, the fixed text, the tool list and each result. */
const sentToModel = (w: World) => w.model.requests.map(request => JSON.stringify(request)).join('\n');

describe('leak test: the assistant never sends task text, comments, subtasks or child names to a model', () => {
  it.each(['owner', 'admin', 'staff', 'viewer'] as const)(
    'a %s asking for the task list sends none of it',
    async role => {
      const w = world();
      await turnOn(w);
      const { owner, board } = await seeded(w);
      const who = role === 'owner' ? owner : await joined(w, owner, board.id, role);

      const outcome = await w.assistant.ask(who, 'list tasks');

      expect(outcome.kind).toBe('answer');
      expect(w.model.requests.length).toBeGreaterThan(0);
      for (const value of NEVER_SENT) {
        expect(sentToModel(w), `${role} request contains ${value}`).not.toContain(value);
      }
    },
  );

  it('a person who asks for one task by id gets the same protection on the detail read', async () => {
    const w = world();
    await turnOn(w);
    const { owner, childTask, plainTask } = await seeded(w);

    await w.assistant.ask(owner, `show task ${childTask.id}`);
    await w.assistant.ask(owner, `show task ${plainTask.id}`);

    expect(w.model.requests.length).toBeGreaterThan(0);
    for (const value of NEVER_SENT) {
      expect(sentToModel(w)).not.toContain(value);
    }
  });

  it('the child-linked task is sent with a hidden title and the mention flag, even to the owner', async () => {
    const w = world();
    await turnOn(w);
    const { owner, childTask } = await seeded(w);

    const outcome = await w.assistant.ask(owner, `show task ${childTask.id}`);

    expect(outcome.kind).toBe('answer');
    expect(sentToModel(w)).toContain(HIDDEN_TITLE);
    expect(sentToModel(w)).toContain('"mentionsCamper":true');
  });

  it('the plain task keeps its title and its status fields, and still loses its description and comments', async () => {
    const w = world();
    await turnOn(w);
    const { owner, board } = await seeded(w);

    await w.assistant.ask(owner, 'list tasks');
    const results = w.model.requests.flatMap(request => request.results);
    const data = results.flatMap(result => result.data) as Array<Record<string, unknown>>;
    const plain = data.find(row => row.title === PLAIN_TITLE);

    expect(data.map(row => row.boardId)).toContain(board.id);
    expect(plain).toMatchObject({ title: PLAIN_TITLE, mentionsCamper: false });
    expect(plain).not.toHaveProperty('description');
    expect(plain).not.toHaveProperty('comments');
    expect(plain).not.toHaveProperty('subtasks');
  });

  it('a draft about a child-linked task shows the person no child text either', async () => {
    const w = world();
    await turnOn(w);
    const { owner, childTask } = await seeded(w);

    const outcome = await w.assistant.ask(owner, ask('task.update', { taskId: childTask.id, title: 'Pickup moved' }));

    expect(outcome.kind).toBe('draft');
    if (outcome.kind !== 'draft') {
      return;
    }
    const shown = JSON.stringify(outcome.draft);
    expect(shown).not.toContain(CHILD);
    expect(shown).not.toContain(CHILD_DESCRIPTION);
    expect(shown).not.toContain(CHILD_TITLE);
    expect(sentToModel(w)).not.toContain(CHILD_TITLE);
  });
});

describe('leak test: the request builder, given real service output, sends none of it', () => {
  it("a summary-style input built from the owner's own board view holds no task body, comment, subtask or camper name", async () => {
    const w = world();
    const { owner, board } = await seeded(w);

    // The owner sees everything on the screen. The model input is still cut down to the allowlist.
    const tasks = await w.kanban.listTasks(owner, board.id);
    const request = buildModelRequest({
      request: 'summarise the board',
      results: [{ tool: 'tasks.list', raw: tasks }],
    });
    const sent = JSON.stringify(request);

    expect(tasks.find(t => t.mentionsCamper)?.description).toBe(CHILD_DESCRIPTION);
    for (const value of NEVER_SENT) {
      expect(sent, value).not.toContain(value);
    }
  });

  it('a task field outside the allowlist, under any name, is dropped before the model sees it', () => {
    const request = buildModelRequest({
      request: 'list tasks',
      results: [
        {
          tool: 'tasks.list',
          raw: [
            {
              id: '00000000-0000-4000-8000-00000000f002',
              title: 'Book the bus',
              description: CHILD_DESCRIPTION,
              subtaskList: [{ title: CHILD_SUBTASK }],
              commentThread: [{ body: CHILD_COMMENT }],
              childMentions: [{ name: CHILD }],
            },
          ],
        },
      ],
    });
    const sent = JSON.stringify(request);

    expect(sent).toContain('Book the bus');
    for (const value of [CHILD_DESCRIPTION, CHILD_SUBTASK, CHILD_COMMENT, CHILD]) {
      expect(sent).not.toContain(value);
    }
  });
});

describe('leak test: the viewer screens hide child text from a person without child access', () => {
  it('a viewer sees the hidden title and no child text in the board or the activity', async () => {
    const w = world();
    const { owner, board } = await seeded(w);
    const viewer = await joined(w, owner, board.id, 'viewer');

    const tasks = JSON.stringify(await w.kanban.listTasks(viewer, board.id));
    const activity = JSON.stringify(await w.kanban.listActivity(viewer, board.id));

    for (const value of [CHILD, CHILD_DESCRIPTION, CHILD_COMMENT, CHILD_SUBTASK, CHILD_TITLE]) {
      expect(tasks, value).not.toContain(value);
      expect(activity, value).not.toContain(value);
    }
    expect(activity).toContain(HIDDEN_TITLE);
    expect(activity).not.toContain(CHILD_SUBTASK);
  });
});
