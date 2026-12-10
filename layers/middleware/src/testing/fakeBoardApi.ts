import { vi } from 'vitest';
import type { ActivityItem, Board, CampPerson, ProjectMember, Task } from '@buxa/contracts';
import { fixturePeople, makeBoard } from '@buxa/shared';
import type { BoardApi } from '../providers/boardActions';

export interface FakeData {
  boards?: Board[];
  tasks?: Task[];
  people?: CampPerson[];
  members?: Record<string, ProjectMember[]>;
  activity?: ActivityItem[];
}

/**
 * A stand-in for the server actions, for tests. The loads answer from `data`; every write is a mock that answers ok unless a test
 * sets its answer (`mockResolvedValueOnce`). Tests read the mocks to see what was sent.
 */
export function fakeBoardApi(data: FakeData = {}) {
  const boards = data.boards ?? [makeBoard()];
  const tasks = data.tasks ?? [];
  const people = data.people ?? fixturePeople;
  const members = data.members ?? {};
  const activity = data.activity ?? [];
  const ok = () => vi.fn(() => Promise.resolve({ kind: 'ok' as const, value: undefined as never }));

  const api = {
    loadBoards: vi.fn(() => Promise.resolve({ ok: true as const, value: boards })),
    loadCampPeople: vi.fn(() => Promise.resolve({ ok: true as const, value: people })),
    loadBoard: vi.fn((boardId: string) => {
      const board = boards.find(b => b.id === boardId);

      return Promise.resolve(
        board
          ? { ok: true as const, value: { board, tasks: tasks.filter(t => t.boardId === boardId) } }
          : { ok: false as const, reason: 'not-found' as const },
      );
    }),
    loadActivity: vi.fn((boardId: string) =>
      Promise.resolve({ ok: true as const, value: activity.filter(a => a.boardId === boardId) }),
    ),
    loadBoardChanges: vi.fn(() => Promise.resolve({ ok: true as const, value: { changedAt: null, revision: 0 } })),
    loadProjectMembers: vi.fn((boardId: string) =>
      Promise.resolve({ ok: true as const, value: members[boardId] ?? [] }),
    ),
    createBoardAction: ok(),
    updateBoardAction: ok(),
    deleteBoardAction: ok(),
    addProjectMemberAction: ok(),
    removeProjectMemberAction: ok(),
    createColumnAction: ok(),
    updateColumnAction: ok(),
    moveColumnAction: ok(),
    deleteColumnAction: ok(),
    createTaskAction: ok(),
    updateTaskAction: ok(),
    moveTaskAction: ok(),
    deleteTaskAction: ok(),
    restoreTaskAction: ok(),
    addCommentAction: ok(),
    addSubtaskAction: ok(),
    toggleSubtaskAction: ok(),
  };

  return api as unknown as BoardApi & Record<keyof typeof api, ReturnType<typeof vi.fn>>;
}
