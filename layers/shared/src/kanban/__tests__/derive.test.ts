import { describe, expect, it } from 'vitest';
import { deriveView } from '../derive';
import { fixturePeople, makeBoard, makeMember, makeState, makeTask } from '../fixtures';
import type { ProjectMember } from '../types';

describe('deriveView', () => {
  it('has no user and no board when nobody is signed in and no board was returned', () => {
    const view = deriveView(makeState({ boards: [] }), 'staff', null);
    expect(view.me).toBeNull();
    expect(view.project).toBeNull();
    expect(view.projects).toEqual([]);
    expect(view.myRole).toBe('member');
    expect(view.readOnly).toBe(false);
  });

  it('resolves the signed-in person and the open board from the server data', () => {
    const board = makeBoard();
    const s = makeState({
      boards: [board],
      members: { [board.id]: [makeMember('p-ava', 'Ava Brooks', 'creator'), makeMember('p-ben', 'Ben Carter')] },
    });
    const view = deriveView(s, 'staff', 'p-ava');
    expect(view.me?.id).toBe('p-ava');
    expect(view.project?.id).toBe(board.id);
    expect(view.members.map(m => m.userId)).toEqual(['p-ava', 'p-ben']);
    expect(view.members[1].user.name).toBe('Ben Carter');
    expect(view.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('maps the camp role to the kanban role, and a viewer reads only', () => {
    const s = makeState();
    expect(deriveView(s, 'owner', 'p-ava').myRole).toBe('owner');
    expect(deriveView(s, 'admin', 'p-ava').myRole).toBe('admin');
    expect(deriveView(s, 'staff', 'p-ava').myRole).toBe('member');
    expect(deriveView(s, 'viewer', 'p-ava')).toMatchObject({ myRole: 'viewer', readOnly: true });
    expect(deriveView(s, null, 'p-ava')).toMatchObject({ myRole: 'viewer', readOnly: true });
  });

  it('gives each task its column kind, and counts only tasks on boards the server returned', () => {
    const board = makeBoard();
    const tasks = [makeTask({ id: 't-1', columnId: 'c-done' }), makeTask({ id: 't-2', boardId: 'gone' })];
    const view = deriveView(makeState({ boards: [board], tasks }), 'staff', 'p-ava');
    expect(view.kindOf(tasks[0])).toBe('done');
    expect(view.wsTasks.map(t => t.id)).toEqual(['t-1']);
  });

  describe('what the person may change on a project (the database rule, migration 0011)', () => {
    const board = makeBoard();
    const withAccess = (access: ProjectMember['access']): ProjectMember => ({
      ...makeMember('p-ava', 'Ava Brooks'),
      access,
    });
    const stateWith = (access: ProjectMember['access']) =>
      makeState({ boards: [board], members: { [board.id]: [withAccess(access)] } });

    it('lets a staff member with edit access change the project, and refuses one with view access', () => {
      expect(deriveView(stateWith('edit'), 'staff', 'p-ava').canEditProject(board.id)).toBe(true);
      expect(deriveView(stateWith('view'), 'staff', 'p-ava').canEditProject(board.id)).toBe(false);
    });

    it('lets a camp admin or owner change any project, whatever their membership access', () => {
      expect(deriveView(stateWith('view'), 'admin', 'p-ava').canEditProject(board.id)).toBe(true);
      expect(deriveView(stateWith('view'), 'owner', 'p-ava').canEditProject(board.id)).toBe(true);
      expect(deriveView(makeState({ boards: [board] }), 'owner', 'p-ava').canEditProject(board.id)).toBe(true);
    });

    it('refuses a camp viewer even with edit access, and a person with no camp', () => {
      expect(deriveView(stateWith('edit'), 'viewer', 'p-ava').canEditProject(board.id)).toBe(false);
      expect(deriveView(stateWith('edit'), null, 'p-ava').canEditProject(board.id)).toBe(false);
    });

    it('refuses a staff member who is not on the project, and an unknown project', () => {
      expect(deriveView(makeState({ boards: [board] }), 'staff', 'p-ava').canEditProject(board.id)).toBe(false);
      expect(deriveView(stateWith('edit'), 'staff', 'p-ava').canEditProject(null)).toBe(false);
    });

    it('lets only a camp admin or owner manage boards (tasks:manage_board)', () => {
      const s = makeState({ boards: [board] });
      expect(deriveView(s, 'owner', 'p-ava').canManageBoards).toBe(true);
      expect(deriveView(s, 'admin', 'p-ava').canManageBoards).toBe(true);
      expect(deriveView(s, 'staff', 'p-ava').canManageBoards).toBe(false);
      expect(deriveView(s, 'viewer', 'p-ava').canManageBoards).toBe(false);
      expect(deriveView(s, null, 'p-ava').canManageBoards).toBe(false);
    });
  });

  it('looks up a person by id, and returns nothing for an unknown id', () => {
    const view = deriveView(makeState(), 'staff', 'p-ava');
    expect(view.userById('p-cia')).toEqual(fixturePeople[2]);
    expect(view.userById(null)).toBeUndefined();
  });
});
