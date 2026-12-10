import type {
  ActivityItem,
  Board,
  BoardState,
  CampPerson,
  Comment,
  ProjectMember,
  Subtask,
  Task,
  UiState,
} from './types';

/*
 * Pure updates to the board state. Each one takes what the server returned and puts it in place. None of them invents data: a board,
 * task or column the server did not return is not in the state. The store (layers/middleware) applies these after a successful write
 * or a load; a conflict or a refusal never reaches these functions, so a stale copy cannot overwrite what the person is editing.
 */

const byId = <T extends { id: string }>(list: readonly T[], item: T): T[] =>
  list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item];

/** The boards the server returned. Tasks and members of a board that is no longer visible are dropped with it. */
export function withBoards(s: BoardState, boards: readonly Board[]): BoardState {
  const keep = new Set(boards.map(b => b.id));
  const boardId = keep.has(s.ui.boardId) ? s.ui.boardId : (boards[0]?.id ?? '');

  return {
    ...s,
    projects: [...boards],
    tasks: s.tasks.filter(t => keep.has(t.boardId)),
    activity: s.activity.filter(a => keep.has(a.boardId)),
    members: Object.fromEntries(Object.entries(s.members).filter(([id]) => keep.has(id))),
    loaded: Object.fromEntries(Object.entries(s.loaded).filter(([id]) => keep.has(id))),
    ui: { ...s.ui, boardId },
  };
}

/** A board read or saved on its own (its columns come with it): replaces that board only. */
export function withBoard(s: BoardState, board: Board): BoardState {
  return { ...s, projects: byId(s.projects, board) };
}

/** Everything the server returned for one board: the board, its tasks, its members and its activity. Marks the board as loaded. */
export function withBoardDetail(
  s: BoardState,
  detail: {
    board: Board;
    tasks: readonly Task[];
    members: readonly ProjectMember[];
    activity: readonly ActivityItem[];
  },
): BoardState {
  const boardId = detail.board.id;

  return {
    ...s,
    projects: byId(s.projects, detail.board),
    tasks: [...s.tasks.filter(t => t.boardId !== boardId), ...detail.tasks],
    members: { ...s.members, [boardId]: [...detail.members] },
    activity: [...s.activity.filter(a => a.boardId !== boardId), ...detail.activity],
    loaded: { ...s.loaded, [boardId]: true },
  };
}

/** One task as the server saved it: added, or replaced by id. */
export function withTask(s: BoardState, task: Task): BoardState {
  return { ...s, tasks: byId(s.tasks, task) };
}

/** A task that was removed from the board (a soft delete on the server). */
export function withoutTask(s: BoardState, taskId: string): BoardState {
  return { ...s, tasks: s.tasks.filter(t => t.id !== taskId) };
}

/** A task with one new comment, as the server returned it. The task's version does not change for a comment. */
export function withComment(task: Task, comment: Comment): Task {
  return { ...task, comments: [...task.comments, comment] };
}

/** A task with one new subtask, or a subtask flipped to done or not. */
export function withSubtask(task: Task, subtask: Subtask): Task {
  return { ...task, subtasks: byId(task.subtasks, subtask) };
}

export function withPeople(s: BoardState, people: readonly CampPerson[]): BoardState {
  return { ...s, people: [...people] };
}

export function withMembers(s: BoardState, boardId: string, members: readonly ProjectMember[]): BoardState {
  return { ...s, members: { ...s.members, [boardId]: [...members] } };
}

export function withActivity(s: BoardState, boardId: string, activity: readonly ActivityItem[]): BoardState {
  return { ...s, activity: [...s.activity.filter(a => a.boardId !== boardId), ...activity] };
}

export function withUi(s: BoardState, patch: Partial<UiState>): BoardState {
  return { ...s, ui: { ...s.ui, ...patch } };
}

/** The tasks of one board as the screen should show them. */
export function tasksOf(s: BoardState, boardId: string): Task[] {
  return s.tasks.filter(t => t.boardId === boardId);
}
