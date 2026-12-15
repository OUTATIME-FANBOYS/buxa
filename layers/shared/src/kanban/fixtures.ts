/*
 * Small builders for the staff board's data, for tests. They make plain objects in the database contract's shape (libs/contracts) with
 * neutral, fixed ids and names. Nothing here is shipped to a camp: the board is read from the database.
 */
import type {
  ActivityItem,
  Board,
  CampPerson,
  Column,
  ColumnKind,
  Comment,
  ProjectMember,
  Subtask,
  Task,
} from '@buxa/contracts';
import { emptyBoardState, type BoardState, type UiState } from './types';

export const fixturePeople: CampPerson[] = [
  { id: 'p-ava', name: 'Ava Brooks' },
  { id: 'p-ben', name: 'Ben Carter' },
  { id: 'p-cia', name: 'Cia Diaz' },
];

export function makeColumn(id: string, name: string, kind: ColumnKind, version = 1): Column {
  return { id, name, kind, version };
}

/** A board with three columns: To do (open), Doing (active) and Done (done). */
export function makeBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: 'b-main',
    version: 1,
    name: 'Main board',
    description: '',
    deadline: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    columns: [
      makeColumn('c-todo', 'To do', 'open'),
      makeColumn('c-doing', 'Doing', 'active'),
      makeColumn('c-done', 'Done', 'done'),
    ],
    ...overrides,
  };
}

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    version: 1,
    boardId: 'b-main',
    columnId: 'c-todo',
    title: 'Write the schedule',
    description: '',
    priority: 'medium',
    assigneeId: null,
    start: null,
    due: null,
    archived: false,
    completedAt: null,
    createdAt: '2026-01-02T00:00:00.000Z',
    createdBy: 'p-ava',
    subtasks: [],
    comments: [],
    mentionsCamper: false,
    childTextHidden: false,
    childMentions: [],
    ...overrides,
  };
}

export function makeSubtask(overrides: Partial<Subtask> = {}): Subtask {
  return { id: 's-1', title: 'Check the room list', done: false, ...overrides };
}

export function makeComment(overrides: Partial<Comment> = {}): Comment {
  return { id: 'cm-1', authorId: 'p-ben', body: 'Looks good.', at: '2026-01-03T10:00:00.000Z', ...overrides };
}

export function makeActivity(overrides: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: 'a-1',
    at: '2026-01-03T09:00:00.000Z',
    actorId: 'p-ava',
    boardId: 'b-main',
    taskId: 't-1',
    taskTitle: 'Write the schedule',
    verb: 'moved',
    detail: 'to Doing',
    ...overrides,
  };
}

export function makeMember(personId: string, name: string, role: 'creator' | 'member' = 'member'): ProjectMember {
  return { personId, name, role, access: 'edit', addedAt: '2026-01-01T00:00:00.000Z' };
}

/** A screen state holding the given boards, tasks and people. Each board is marked as loaded, as a successful load would. */
export function makeState(
  parts: {
    boards?: Board[];
    tasks?: Task[];
    people?: CampPerson[];
    members?: Record<string, ProjectMember[]>;
    activity?: ActivityItem[];
    ui?: Partial<UiState>;
  } = {},
): BoardState {
  const boards = parts.boards ?? [makeBoard()];
  const base = emptyBoardState({ boardId: boards[0]?.id ?? '', view: 'board', ...parts.ui });

  return {
    ...base,
    people: parts.people ?? fixturePeople,
    projects: boards,
    tasks: parts.tasks ?? [],
    activity: parts.activity ?? [],
    members: parts.members ?? {},
    loaded: Object.fromEntries(boards.map(b => [b.id, true as const])),
  };
}
