import { describe, expect, it } from 'vitest';
import { ROUTES, boardPath, isCampPath, personPath } from './routes';

describe('ROUTES', () => {
  it('keeps every address unique', () => {
    const values = Object.values(ROUTES);
    expect(new Set(values).size).toBe(values.length);
  });

  it('puts every work page and camp operations page under /camp', () => {
    // The guardian area is outside /camp on purpose: a family has no camp membership (see the parent portal plan).
    // The Ask Buxa page is at /assistant, as its spec asks. It still needs a session and a camp.
    const outsideCamp = (p: string) =>
      p === ROUTES.askBuxa ||
      p === ROUTES.home ||
      p === ROUTES.signIn ||
      // Account recovery and the second factor work without a camp.
      p === ROUTES.forgotPassword ||
      p === ROUTES.authConfirm ||
      p === ROUTES.newPassword ||
      p === ROUTES.twoStep ||
      p === ROUTES.account ||
      p.startsWith(`${ROUTES.account}/`) ||
      p === ROUTES.parent ||
      p.startsWith(`${ROUTES.parent}/`);
    for (const path of Object.values(ROUTES).filter(p => !outsideCamp(p))) {
      expect(isCampPath(path)).toBe(true);
    }
  });

  it('keeps the guardian area under /parent, outside the camp area', () => {
    expect(ROUTES.parent).toBe('/parent');
    expect(isCampPath(ROUTES.parentSchedule)).toBe(false);
    expect(isCampPath(ROUTES.parentAttendance)).toBe(false);
  });

  it('keeps the profile outside the camp area, so it opens without a camp', () => {
    expect(ROUTES.account).toBe('/account');
    expect(isCampPath(ROUTES.account)).toBe(false);
  });

  it('gives the task pages their /camp addresses', () => {
    expect([
      ROUTES.camp,
      ROUTES.tasks,
      ROUTES.projects,
      ROUTES.boards,
      ROUTES.calendar,
      ROUTES.stats,
      ROUTES.settings,
    ]).toEqual([
      '/camp',
      '/camp/tasks',
      '/camp/projects',
      '/camp/boards',
      '/camp/calendar',
      '/camp/stats',
      '/camp/settings',
    ]);
  });

  it('no longer defines the old kanban address', () => {
    expect(Object.values(ROUTES)).not.toContain('/kanban');
    expect(ROUTES).not.toHaveProperty('kanban');
  });
});

describe('boardPath', () => {
  it('builds the board address of one project under /camp/boards', () => {
    expect(boardPath('p-1')).toBe('/camp/boards/p-1');
  });

  it('encodes the id, so it cannot change the address', () => {
    expect(boardPath('a/b?c')).toBe('/camp/boards/a%2Fb%3Fc');
  });
});

describe('personPath', () => {
  it('still builds a person address under /camp/people', () => {
    expect(personPath('42')).toBe('/camp/people/42');
  });
});
