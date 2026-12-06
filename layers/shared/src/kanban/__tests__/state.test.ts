import { describe, expect, it } from 'vitest';
import { makeBoard, makeComment, makeState, makeSubtask, makeTask, makeMember } from '../fixtures';
import {
  tasksOf,
  withBoard,
  withBoardDetail,
  withBoards,
  withComment,
  withSubtask,
  withTask,
  withoutTask,
} from '../state';

describe('state updates', () => {
  it('withBoards keeps only the boards the server returned, and their tasks', () => {
    const keep = makeBoard({ id: 'b-keep' });
    const s = makeState({
      boards: [makeBoard({ id: 'b-keep' }), makeBoard({ id: 'b-drop' })],
      tasks: [makeTask({ id: 't-1', boardId: 'b-keep' }), makeTask({ id: 't-2', boardId: 'b-drop' })],
    });
    const next = withBoards(s, [keep]);
    expect(next.projects.map(p => p.id)).toEqual(['b-keep']);
    expect(next.tasks.map(t => t.id)).toEqual(['t-1']);
    expect(next.ui.boardId).toBe('b-keep');
  });

  it('withBoard replaces one board and leaves the others alone', () => {
    const s = makeState({ boards: [makeBoard({ id: 'b-a', name: 'A' }), makeBoard({ id: 'b-b', name: 'B' })] });
    const next = withBoard(s, makeBoard({ id: 'b-a', name: 'A2', version: 2 }));
    expect(next.projects.map(p => [p.id, p.name, p.version])).toEqual([
      ['b-a', 'A2', 2],
      ['b-b', 'B', 1],
    ]);
  });

  it('withBoardDetail stores the board, tasks, members and activity, and marks the board loaded', () => {
    const board = makeBoard({ id: 'b-x' });
    const next = withBoardDetail(makeState({ boards: [] }), {
      board,
      tasks: [makeTask({ id: 't-x', boardId: 'b-x' })],
      members: [makeMember('p-ava', 'Ava Brooks', 'creator')],
      activity: [],
    });
    expect(next.projects.map(p => p.id)).toEqual(['b-x']);
    expect(tasksOf(next, 'b-x').map(t => t.id)).toEqual(['t-x']);
    expect(next.members['b-x']).toHaveLength(1);
    expect(next.loaded['b-x']).toBe(true);
  });

  it('withTask adds a task, or replaces it by id with the version the server returned', () => {
    const s = makeState({ tasks: [makeTask({ id: 't-1', version: 1, title: 'Old' })] });
    const next = withTask(s, makeTask({ id: 't-1', version: 2, title: 'New' }));
    expect(next.tasks).toHaveLength(1);
    expect(next.tasks[0]).toMatchObject({ title: 'New', version: 2 });
    expect(withTask(s, makeTask({ id: 't-2' })).tasks.map(t => t.id)).toEqual(['t-1', 't-2']);
  });

  it('withoutTask removes one task', () => {
    const s = makeState({ tasks: [makeTask({ id: 't-1' }), makeTask({ id: 't-2' })] });
    expect(withoutTask(s, 't-1').tasks.map(t => t.id)).toEqual(['t-2']);
  });

  it('withComment adds the comment to the task without changing its version', () => {
    const task = makeTask({ version: 3 });
    const next = withComment(task, makeComment({ id: 'cm-9', body: 'Hi' }));
    expect(next.comments.map(c => c.id)).toEqual(['cm-9']);
    expect(next.version).toBe(3);
  });

  it('withSubtask adds a subtask, or replaces it when it is flipped', () => {
    const task = makeTask({ subtasks: [makeSubtask({ id: 's-1', done: false })] });
    expect(withSubtask(task, makeSubtask({ id: 's-1', done: true })).subtasks).toEqual([
      makeSubtask({ id: 's-1', done: true }),
    ]);
    expect(withSubtask(task, makeSubtask({ id: 's-2' })).subtasks.map(x => x.id)).toEqual(['s-1', 's-2']);
  });
});
