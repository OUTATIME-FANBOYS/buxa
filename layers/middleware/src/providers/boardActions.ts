import type {
  ActivityItem,
  Board,
  BoardChanges,
  CampPerson,
  Column,
  Comment,
  ProjectMember,
  Subtask,
  Task,
} from '@buxa/contracts';
import type { ActionOutcome } from '@buxa/shared';
import {
  withActivity,
  withBoard,
  withBoardDetail,
  withBoards,
  withComment,
  withMembers,
  withPeople,
  withSubtask,
  withTask,
  withUi,
  withoutTask,
  type BoardState,
  type ViewKind,
} from '@buxa/shared';

/*
 * The staff board's actions. Every write goes to the server through the action it names, and what the server answers decides what the
 * screen shows: a saved change is put in the state, a refusal is said in a notice, and a conflict (the server has a newer version than
 * the one the screen read) is said in a notice with a reload, and nothing in the state changes, so the person's unsaved edit is never
 * overwritten. Only the server's copy is ever put in the state. The browser keeps no board data of its own.
 */

/** A load outcome as the server answers it: the data, or the reason it cannot be shown. */
export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'forbidden' | 'not-found' };

export interface ColumnConflict {
  kind: 'conflict';
  currentVersion: number;
  column: Column;
}
export interface BoardConflict {
  kind: 'conflict';
  currentVersion: number;
  board: Board;
}
export interface TaskConflict {
  kind: 'conflict';
  currentVersion: number;
  task: Task;
}

/** The server actions the board uses. The web app passes its server actions in; this package never imports them. */
export interface BoardApi {
  loadBoards(): Promise<Loaded<Board[]>>;
  loadCampPeople(): Promise<Loaded<CampPerson[]>>;
  loadBoard(boardId: string): Promise<Loaded<{ board: Board; tasks: Task[] }>>;
  loadActivity(boardId: string): Promise<Loaded<ActivityItem[]>>;
  /** The board's change marker, polled by the store to decide whether to reload the board. */
  loadBoardChanges(boardId: string): Promise<Loaded<BoardChanges>>;
  loadProjectMembers(boardId: string): Promise<Loaded<ProjectMember[]>>;
  createBoardAction(input: unknown): Promise<ActionOutcome<Board>>;
  updateBoardAction(boardId: string, input: unknown): Promise<ActionOutcome<Board> | BoardConflict>;
  deleteBoardAction(boardId: string, input: unknown): Promise<ActionOutcome<void> | BoardConflict>;
  addProjectMemberAction(boardId: string, personId: string): Promise<ActionOutcome<ProjectMember>>;
  removeProjectMemberAction(boardId: string, personId: string): Promise<ActionOutcome<null>>;
  setProjectMemberAccessAction(
    boardId: string,
    personId: string,
    access: ProjectMember['access'],
  ): Promise<ActionOutcome<null>>;
  createColumnAction(boardId: string, input: unknown): Promise<ActionOutcome<Column>>;
  updateColumnAction(columnId: string, input: unknown): Promise<ActionOutcome<Column> | ColumnConflict>;
  moveColumnAction(columnId: string, input: unknown): Promise<ActionOutcome<Column> | ColumnConflict>;
  deleteColumnAction(columnId: string, input: unknown): Promise<ActionOutcome<void> | ColumnConflict>;
  createTaskAction(boardId: string, input: unknown): Promise<ActionOutcome<Task>>;
  updateTaskAction(taskId: string, input: unknown): Promise<ActionOutcome<Task> | TaskConflict>;
  moveTaskAction(
    taskId: string,
    target: { columnId: string; beforeTaskId?: string | null; expectedVersion: number },
  ): Promise<ActionOutcome<Task> | TaskConflict>;
  deleteTaskAction(taskId: string): Promise<ActionOutcome<void>>;
  restoreTaskAction(taskId: string): Promise<ActionOutcome<Task>>;
  addCommentAction(taskId: string, input: unknown): Promise<ActionOutcome<Comment>>;
  addSubtaskAction(taskId: string, input: unknown): Promise<ActionOutcome<Subtask>>;
  toggleSubtaskAction(taskId: string, subtaskId: string): Promise<ActionOutcome<Subtask>>;
}

export interface ActionHost {
  api: BoardApi;
  /** Changes the state. Only ever given the server's data. */
  set(fn: (s: BoardState) => BoardState): void;
  /** The latest state (the ref, so a callback sees changes made a moment ago). */
  get(): BoardState;
  notify(text: string, opts?: { tone?: 'error'; action?: { label: string; run: () => void } }): void;
  /** Records the change revision a board was loaded at, so the next poll reloads only when it moves on. */
  markSeen(boardId: string, revision: number): void;
}

/** What a write hands back to the screen that made it. A conflict is not an error: the screen keeps its edit. */
export type Saved<T> = { kind: 'saved'; value: T } | { kind: 'refused'; message: string } | { kind: 'conflict' };

export const CONFLICT_EDIT =
  'This changed on the server while you were editing it. Reload to see the latest version. Your edit is still here.';
export const CONFLICT_MOVE = 'This task moved on the server. The board has been reloaded.';
export const CONFLICT_BOARD = 'This changed on the server while you were editing it. Reload to see the latest version.';
const LOAD_FAILED = 'Could not load the board. Check your connection and try again.';

/** Shows a refusal or invalid input as a notice; a success passes through. */
function settle<T>(h: ActionHost, outcome: ActionOutcome<T>): Saved<T> {
  if (outcome.kind === 'ok') {
    return { kind: 'saved', value: outcome.value };
  }
  h.notify(outcome.message, { tone: 'error' });

  return { kind: 'refused', message: outcome.message };
}

/** The reload notice for a stale write. Its button loads the board again. */
function conflict(h: ActionHost, boardId: string, text: string): { kind: 'conflict' } {
  h.notify(text, { tone: 'error', action: { label: 'Reload', run: () => void openBoard(h, boardId) } });

  return { kind: 'conflict' };
}

/** Loads one board's columns, tasks, members and activity, and puts them in the state. A board that is no longer visible leaves it. */
export async function openBoard(h: ActionHost, boardId: string): Promise<boolean> {
  // The marker is read before the board, so a change made while the board loads is seen by the next poll rather than missed.
  const marker = await h.api.loadBoardChanges(boardId);
  const [detail, members, activity] = await Promise.all([
    h.api.loadBoard(boardId),
    h.api.loadProjectMembers(boardId),
    h.api.loadActivity(boardId),
  ]);
  if (!detail.ok) {
    // Not visible any more (or not in this camp): the server does not return it, so neither does the screen.
    h.set(s =>
      withBoards(
        s,
        s.projects.filter(p => p.id !== boardId),
      ),
    );

    return false;
  }
  if (!members.ok || !activity.ok) {
    h.notify(LOAD_FAILED, { tone: 'error' });

    return false;
  }
  if (marker.ok) {
    h.markSeen(boardId, marker.value.revision);
  }
  h.set(s =>
    withBoardDetail(s, {
      board: detail.value.board,
      tasks: detail.value.tasks,
      members: members.value,
      activity: activity.value,
    }),
  );

  return true;
}

/** Loads the boards the person can see, the camp's people, and every board's contents. Called once, when the work area opens. */
export async function loadAll(h: ActionHost): Promise<'ready' | 'failed'> {
  const [boards, people] = await Promise.all([h.api.loadBoards(), h.api.loadCampPeople()]);
  if (!boards.ok || !people.ok) {
    h.notify(LOAD_FAILED, { tone: 'error' });

    return 'failed';
  }
  h.set(s => withPeople(withBoards(s, boards.value), people.value));
  await Promise.all(boards.value.map(b => openBoard(h, b.id)));

  return 'ready';
}

/** Reloads the people and the boards list, for the pickers after a change to who is in the camp. */
async function refreshActivity(h: ActionHost, boardId: string): Promise<void> {
  const activity = await h.api.loadActivity(boardId);
  if (activity.ok) {
    h.set(s => withActivity(s, boardId, activity.value));
  }
}

/** Creates the action set. The store calls this once, so the functions keep their identity across renders. */
export function createBoardActions(h: ActionHost) {
  /** Applies a saved or conflicting task write. Only a saved task changes the state. */
  const taskWrite = (
    outcome: ActionOutcome<Task> | TaskConflict,
    boardId: string,
    conflictText: string,
  ): Saved<Task> => {
    if (outcome.kind === 'conflict') {
      return conflict(h, boardId, conflictText);
    }
    const saved = settle(h, outcome);
    if (saved.kind === 'saved') {
      h.set(s => withTask(s, saved.value));
      void refreshActivity(h, boardId);
    }

    return saved;
  };

  const self = {
    // ---- loading ----
    loadAll: () => loadAll(h),
    openBoard: (boardId: string) => openBoard(h, boardId),

    // ---- view (UI state only) ----
    selectBoard: (boardId: string) => h.set(s => withUi(s, { boardId: boardId })),
    setView: (view: ViewKind) => h.set(s => withUi(s, { view })),

    // ---- boards ----
    async createBoard(input: unknown): Promise<Saved<Board>> {
      const saved = settle(h, await h.api.createBoardAction(input));
      if (saved.kind === 'saved') {
        await openBoard(h, saved.value.id);
        h.set(s => withUi(s, { boardId: saved.value.id }));
      }

      return saved;
    },
    /** Saves a board's own fields. `board` is the board as the screen read it: its version goes with the save. */
    async updateBoard(board: Board, patch: Record<string, unknown>): Promise<Saved<Board>> {
      const outcome = await h.api.updateBoardAction(board.id, { ...patch, expectedVersion: board.version });
      if (outcome.kind === 'conflict') {
        return conflict(h, board.id, CONFLICT_BOARD);
      }
      const saved = settle(h, outcome);
      if (saved.kind === 'saved') {
        h.set(s => withBoard(s, saved.value));
      }

      return saved;
    },
    async deleteBoard(board: Board): Promise<Saved<void>> {
      const outcome = await h.api.deleteBoardAction(board.id, { expectedVersion: board.version });
      if (outcome.kind === 'conflict') {
        return conflict(h, board.id, CONFLICT_BOARD);
      }
      const saved = settle(h, outcome);
      if (saved.kind === 'saved') {
        h.set(s =>
          withBoards(
            s,
            s.projects.filter(p => p.id !== board.id),
          ),
        );
      }

      return saved;
    },

    // ---- members ----
    async addMember(boardId: string, personId: string): Promise<Saved<ProjectMember>> {
      const saved = settle(h, await h.api.addProjectMemberAction(boardId, personId));
      if (saved.kind === 'saved') {
        const members = await h.api.loadProjectMembers(boardId);
        if (members.ok) {
          h.set(s => withMembers(s, boardId, members.value));
        }
      }

      return saved;
    },
    async setMemberAccess(boardId: string, personId: string, access: ProjectMember['access']): Promise<Saved<null>> {
      const saved = settle(h, await h.api.setProjectMemberAccessAction(boardId, personId, access));
      if (saved.kind === 'saved') {
        const members = await h.api.loadProjectMembers(boardId);
        if (members.ok) {
          h.set(s => withMembers(s, boardId, members.value));
        }
      }

      return saved;
    },
    async removeMember(boardId: string, personId: string): Promise<Saved<null>> {
      const saved = settle(h, await h.api.removeProjectMemberAction(boardId, personId));
      if (saved.kind === 'saved') {
        const members = await h.api.loadProjectMembers(boardId);
        if (members.ok) {
          h.set(s => withMembers(s, boardId, members.value));
        }
      }

      return saved;
    },

    // ---- columns ----
    async createColumn(boardId: string, input: { name: string; kind: Column['kind'] }): Promise<Saved<Column>> {
      const saved = settle(h, await h.api.createColumnAction(boardId, input));
      if (saved.kind === 'saved') {
        const column = saved.value;
        h.set(s => {
          const board = s.projects.find(p => p.id === boardId);

          return board ? withBoard(s, { ...board, columns: [...board.columns, column] }) : s;
        });
      }

      return saved;
    },
    /** Renames a column or changes its kind. `column` is the column as the screen read it. */
    async updateColumn(
      boardId: string,
      column: Column,
      patch: { name?: string; kind?: Column['kind'] },
    ): Promise<Saved<Column>> {
      const outcome = await h.api.updateColumnAction(column.id, { ...patch, expectedVersion: column.version });
      if (outcome.kind === 'conflict') {
        return conflict(h, boardId, CONFLICT_EDIT);
      }
      const saved = settle(h, outcome);
      if (saved.kind === 'saved') {
        const next = saved.value;
        h.set(s => {
          const board = s.projects.find(p => p.id === boardId);

          return board ? withBoard(s, { ...board, columns: board.columns.map(c => (c.id === next.id ? next : c)) }) : s;
        });
        // A change of kind re-applies the done rule to the column's tasks, so the board is read again.
        await openBoard(h, boardId);
      }

      return saved;
    },
    /** Places a column before `beforeColumnId` (null: last). A move that the server refuses as stale reloads the board. */
    async moveColumn(boardId: string, column: Column, beforeColumnId: string | null): Promise<Saved<Column>> {
      const outcome = await h.api.moveColumnAction(column.id, {
        expectedVersion: column.version,
        beforeColumnId,
      });
      if (outcome.kind === 'conflict') {
        await openBoard(h, boardId);

        return conflict(h, boardId, CONFLICT_MOVE);
      }
      const saved = settle(h, outcome);
      if (saved.kind === 'saved') {
        await openBoard(h, boardId);
      }

      return saved;
    },
    /** Deletes a column; its tasks move to `moveToColumnId` first (the server does that in the same change). */
    async deleteColumn(boardId: string, column: Column, moveToColumnId: string): Promise<Saved<void>> {
      const outcome = await h.api.deleteColumnAction(column.id, {
        expectedVersion: column.version,
        moveToColumnId,
      });
      if (outcome.kind === 'conflict') {
        return conflict(h, boardId, CONFLICT_EDIT);
      }
      const saved = settle(h, outcome);
      if (saved.kind === 'saved') {
        await openBoard(h, boardId);
      }

      return saved;
    },

    // ---- tasks ----
    async createTask(boardId: string, input: Record<string, unknown>): Promise<Saved<Task>> {
      const saved = settle(h, await h.api.createTaskAction(boardId, input));
      if (saved.kind === 'saved') {
        h.set(s => withTask(s, saved.value));
        void refreshActivity(h, boardId);
      }

      return saved;
    },
    /** Saves a task's fields. `task` is the task as the screen read it; a stale version is a conflict, and the screen's edit is kept. */
    updateTask(task: Task, patch: Record<string, unknown>): Promise<Saved<Task>> {
      return h.api
        .updateTaskAction(task.id, { ...patch, expectedVersion: task.version })
        .then(outcome => taskWrite(outcome, task.boardId, CONFLICT_EDIT));
    },
    /** Moves a task to a column, above `beforeTaskId` (null: the end). A stale move reloads the board. */
    moveTask(task: Task, columnId: string, beforeTaskId: string | null): Promise<Saved<Task>> {
      return h.api
        .moveTaskAction(task.id, { columnId, beforeTaskId, expectedVersion: task.version })
        .then(async outcome => {
          const saved = taskWrite(outcome, task.boardId, CONFLICT_MOVE);
          if (saved.kind === 'conflict') {
            await openBoard(h, task.boardId);
          }

          return saved;
        });
    },
    archiveTask(task: Task, archived: boolean): Promise<Saved<Task>> {
      return self.updateTask(task, { archived });
    },
    async deleteTask(task: Task): Promise<Saved<void>> {
      const saved = settle(h, await h.api.deleteTaskAction(task.id));
      if (saved.kind === 'saved') {
        h.set(s => withoutTask(s, task.id));
        void refreshActivity(h, task.boardId);
      }

      return saved;
    },
    async restoreTask(task: Task): Promise<Saved<Task>> {
      const saved = settle(h, await h.api.restoreTaskAction(task.id));
      if (saved.kind === 'saved') {
        h.set(s => withTask(s, saved.value));
        void refreshActivity(h, task.boardId);
      }

      return saved;
    },
    /** Copies a task's fields and checklist into a new task in the same column. The copy is a new task on the server. */
    async duplicateTask(task: Task): Promise<Saved<Task>> {
      const copy = await self.createTask(task.boardId, {
        columnId: task.columnId,
        title: `${task.title} (copy)`.slice(0, 140),
        description: task.description,
        priority: task.priority,
        assigneeId: task.assigneeId,
        start: task.start,
        due: task.due,
      });
      if (copy.kind !== 'saved') {
        return copy;
      }
      for (const sub of task.subtasks) {
        const made = await h.api.addSubtaskAction(copy.value.id, { title: sub.title });
        if (made.kind === 'ok') {
          const subtask = made.value;
          h.set(s => {
            const current = s.tasks.find(t => t.id === copy.value.id);

            return current ? withTask(s, withSubtask(current, subtask)) : s;
          });
        }
      }

      return copy;
    },

    // ---- comments and checklist ----
    async addComment(task: Task, body: string): Promise<Saved<Comment>> {
      const saved = settle(h, await h.api.addCommentAction(task.id, { body }));
      if (saved.kind === 'saved') {
        const comment = saved.value;
        h.set(s => {
          const current = s.tasks.find(t => t.id === task.id);

          return current ? withTask(s, withComment(current, comment)) : s;
        });
        void refreshActivity(h, task.boardId);
      }

      return saved;
    },
    async addSubtask(task: Task, title: string): Promise<Saved<Subtask>> {
      const saved = settle(h, await h.api.addSubtaskAction(task.id, { title }));
      if (saved.kind === 'saved') {
        const subtask = saved.value;
        h.set(s => {
          const current = s.tasks.find(t => t.id === task.id);

          return current ? withTask(s, withSubtask(current, subtask)) : s;
        });
      }

      return saved;
    },
    async toggleSubtask(task: Task, subtaskId: string): Promise<Saved<Subtask>> {
      const saved = settle(h, await h.api.toggleSubtaskAction(task.id, subtaskId));
      if (saved.kind === 'saved') {
        const subtask = saved.value;
        h.set(s => {
          const current = s.tasks.find(t => t.id === task.id);

          return current ? withTask(s, withSubtask(current, subtask)) : s;
        });
      }

      return saved;
    },
  };

  return self;
}

export type BoardActions = ReturnType<typeof createBoardActions>;
