import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, OrgAccess } from '@buxa/domain';
import type { LandingFacts } from '@buxa/domain';

const h = vi.hoisted(() => ({
  ctx: null as null | { facts: LandingFacts; access: OrgAccess | null; actor: Actor | null },
  campHome: vi.fn(),
  kanbanBoards: [] as { id: string; name: string }[],
  kanbanTasks: [] as unknown[],
  sessions: [] as { id: string }[],
  roster: [] as { camperId: string; name: string; age: number | null }[],
  rosterRefused: false,
  rosterCalls: [] as string[],
  classesBySession: new Map<string, unknown[]>(),
  guardedCamps: [] as { orgId: string; name: string; timezone: string }[],
  children: [] as { id: string; givenName: string; familyName: string; dateOfBirth: string }[],
  schedule: [] as {
    sessionName: string | null;
    className: string;
    location: string;
    startsAt: string;
    endsAt: string;
  }[],
}));

vi.mock('../landingPath', () => ({ landingContext: () => Promise.resolve(h.ctx) }));
vi.mock('../../../admin/camp/campHome', () => ({ campHomeFor: h.campHome }));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({
    pool: {},
    services: {
      orgs: {
        getCamp: () => Promise.resolve({ id: 'o1', name: 'Lake Camp', timezone: 'America/Los_Angeles' }),
      },
      kanban: {
        listBoards: () => Promise.resolve(h.kanbanBoards),
        listTasks: () => Promise.resolve(h.kanbanTasks),
      },
      classes: {
        listSessions: () => Promise.resolve({ ok: true, value: h.sessions }),
        listClasses: (_actor: unknown, sessionId: string) =>
          Promise.resolve({ ok: true, value: h.classesBySession.get(sessionId) ?? [] }),
        listMyRoster: (_actor: unknown, classId: string) => {
          h.rosterCalls.push(classId);
          if (h.rosterRefused) return Promise.reject(new Error('refused'));

          return Promise.resolve(h.roster);
        },
      },
    },
  }),
}));
vi.mock('../../../../guardian/guardianPortal', () => ({
  guardedCamps: () => Promise.resolve(h.guardedCamps),
  guardedChildren: () => Promise.resolve(h.children),
  childSchedule: () => Promise.resolve(h.schedule),
}));

import { getHomeData } from '../getHomeData';

const session = { user: { id: 'u-1', firstName: 'Ada' } } as never;
const actor = (role: OrgAccess, extra: Partial<Actor> = {}): Actor => ({ userId: 'u-1', orgId: 'o1', role, ...extra });
const CAMP_HOME = {
  campId: 'o1',
  name: 'Lake Camp',
  firstName: 'Ada',
  canRename: false,
  people: 3,
  onSite: 2,
  checkedInToday: 4,
  validMemberships: 1,
  upcomingSessions: [{ id: 'c1', className: 'Swim', startsAt: '2027-01-11T17:00:00.000Z', location: 'Pool' }],
  checkInsByDay: { days: [], complete: true },
  onSiteByAge: null,
  membershipStatus: null,
};

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // Pin "now" to 10 Jan 2027, 04:00 in Los Angeles, so the camp day is known.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00.000Z'));
  h.campHome.mockReset().mockResolvedValue(CAMP_HOME);
  h.kanbanBoards = [{ id: 'b1', name: 'Board one' }];
  h.kanbanTasks = [];
  h.sessions = [{ id: 's1' }];
  h.classesBySession = new Map([
    [
      's1',
      [
        { id: 'mon', name: 'Clay', startsAt: '2027-01-11T17:00:00.000Z', location: 'Studio' }, // Mon 9:00 Los Angeles
        { id: 'fri', name: 'Film', startsAt: '2027-01-15T17:00:00.000Z', location: 'Hall' },
      ],
    ],
  ]);
  h.guardedCamps = [];
  h.children = [];
  h.schedule = [];
  h.roster = [];
  h.rosterRefused = false;
  h.rosterCalls = [];
});

describe('getHomeData returns only the variant for the landing kind', () => {
  it.each<[string, Partial<NonNullable<typeof h.ctx>>, string]>([
    [
      'owner gets the admin shape with tasks and check-ins',
      {
        facts: { home: 'camp', parentPortalOn: true, selectedCamp: { instructorView: false, projectsRead: true } },
        access: 'owner',
        actor: actor('owner'),
      },
      'admin',
    ],
    [
      'plain viewer gets the camp shape with no check-in or tasks keys',
      {
        facts: { home: 'camp', parentPortalOn: true, selectedCamp: { instructorView: false, projectsRead: true } },
        access: 'viewer',
        actor: actor('viewer'),
      },
      'camp',
    ],
    [
      'teacher gets the teacher shape',
      {
        facts: { home: 'teacher', parentPortalOn: true, selectedCamp: { instructorView: true, projectsRead: true } },
        access: 'viewer',
        actor: actor('viewer', { instructor: true, options: ['projects.read', 'instructor.check_in_out'] }),
      },
      'teacher',
    ],
  ])('%s', async (_name, ctx, kind) => {
    h.ctx = { access: null, actor: null, ...ctx } as NonNullable<typeof h.ctx>;
    const data = await getHomeData(session);
    expect(data?.kind).toBe(kind);
  });

  it('admin: tasks and check-ins are present, and the counts come from the visible rows', async () => {
    h.ctx = {
      facts: { home: 'camp', parentPortalOn: true, selectedCamp: { instructorView: false, projectsRead: true } },
      access: 'admin',
      actor: actor('admin'),
    };
    h.kanbanTasks = [
      {
        id: 't1',
        boardId: 'b1',
        title: 'Paint',
        due: '2027-01-09',
        assigneeId: null,
        archived: false,
        completedAt: null,
        childTextHidden: false,
        childMentions: [],
      },
    ];
    const data = await getHomeData(session);
    expect(data).toMatchObject({
      kind: 'admin',
      today: { onSite: 2, checkedInToday: 4 },
      upcomingClasses: [{ id: 'c1', className: 'Swim', location: 'Pool' }],
      tasks: { open: 1, overdue: 1, dueSoon: 0, rows: [{ id: 't1', title: 'Paint' }] },
    });
    expect(data).toHaveProperty('checkInsByDay');
  });

  it('teacher without a board (no projects.read): no tasks, and no check-in card without the option', async () => {
    h.ctx = {
      facts: { home: 'teacher', parentPortalOn: true, selectedCamp: { instructorView: true, projectsRead: false } },
      access: 'viewer',
      actor: actor('viewer', { instructor: true, options: [] }),
    };
    const data = await getHomeData(session);
    expect(data).toMatchObject({ kind: 'teacher', tasks: null, canCheckIn: false });
  });

  it('teacher: today, next and this-week are split by the camp day, not the server or browser zone', async () => {
    h.ctx = {
      facts: { home: 'teacher', parentPortalOn: true, selectedCamp: { instructorView: true, projectsRead: true } },
      access: 'viewer',
      actor: actor('viewer', { instructor: true, options: ['projects.read'] }),
    };
    const data = await getHomeData(session);
    // Today is 10 Jan in the camp. Clay is at 09:00 on 11 Jan (Los Angeles), so it is the next class, not today's.
    expect(data).toMatchObject({ kind: 'teacher', nextClass: { id: 'mon' } });
    expect((data as { todayClasses: unknown[] }).todayClasses).toEqual([]);
    expect((data as { thisWeek: { id: string }[] }).thisWeek.map(c => c.id)).toEqual(['mon', 'fri']);
  });

  it('parent: only the viewers own children, with their week in camp time and no task data', async () => {
    h.ctx = { facts: { home: 'family', parentPortalOn: true, selectedCamp: null }, access: null, actor: null };
    h.guardedCamps = [{ orgId: 'o1', name: 'Lake Camp', timezone: 'America/Los_Angeles' }];
    h.children = [{ id: 'k1', givenName: 'Ava', familyName: 'Ng', dateOfBirth: '2015-02-01' }];
    h.schedule = [
      {
        sessionName: null,
        className: 'Clay',
        location: 'Studio',
        startsAt: '2027-01-11T17:00:00.000Z',
        endsAt: '2027-01-11T18:00:00.000Z',
      },
    ];
    const data = await getHomeData(session);
    expect(data).toEqual({
      kind: 'parent',
      firstName: 'Ada',
      children: [
        {
          id: 'k1',
          givenName: 'Ava',
          familyName: 'Ng',
          campId: 'o1',
          campName: 'Lake Camp',
          timeZone: 'America/Los_Angeles',
          thisWeek: [expect.objectContaining({ className: 'Clay', location: 'Studio' })],
        },
      ],
    });
    expect(data).not.toHaveProperty('tasks');
  });

  it('returns null when there is no camp to show a camp home for', async () => {
    h.ctx = { facts: { home: 'camp', parentPortalOn: true, selectedCamp: null }, access: null, actor: null };
    expect(await getHomeData(session)).toBeNull();
  });

  describe('teacher home: child details', () => {
    const teacher = {
      facts: { home: 'teacher', parentPortalOn: true, selectedCamp: { instructorView: true, projectsRead: true } },
      access: 'viewer',
      actor: actor('viewer', { instructor: true, options: ['projects.read'] }),
    } as const;

    beforeEach(() => {
      // A class today at 10:00 Los Angeles on 10 Jan, so the teacher has a first class today with a roster.
      h.classesBySession = new Map([
        ['s1', [{ id: 'today', name: 'Acrylics', startsAt: '2027-01-10T18:00:00.000Z', location: 'Studio 1' }]],
      ]);
      h.roster = [
        { camperId: 'a', name: 'Eli Gupta', age: 4 },
        { camperId: 'b', name: 'Kai Fontaine', age: 8 },
        { camperId: 'c', name: 'Mia Park', age: null },
      ];
    });

    it('without people:read_child_details: no alerts field content, and no allergy or medical text in the response', async () => {
      h.ctx = { ...teacher };
      const data = await getHomeData(session);
      expect(data).toMatchObject({ kind: 'teacher', alerts: null });
      expect(JSON.stringify(data)).not.toMatch(/allerg|medical|asthma|inhaler/i);
    });

    it('the roster gives the count and the age range for the first class today, without names', async () => {
      h.ctx = { ...teacher };
      const data = await getHomeData(session);
      expect(data).toMatchObject({
        todayRoster: { classId: 'today', campers: 3, ageMin: 4, ageMax: 8 },
      });
      expect(JSON.stringify((data as { todayRoster: unknown }).todayRoster)).not.toMatch(/Eli|Kai|Mia/);
    });

    it('a refused roster read gives a null roster, not an error', async () => {
      h.ctx = { ...teacher };
      h.rosterRefused = true;
      const data = await getHomeData(session);
      expect(data).toMatchObject({ kind: 'teacher', todayRoster: null });
    });

    it('no class today: no roster is read', async () => {
      h.ctx = { ...teacher };
      h.classesBySession = new Map();
      const data = await getHomeData(session);
      expect(data).toMatchObject({ kind: 'teacher', todayRoster: null, todayClasses: [] });
      expect(h.rosterCalls).toEqual([]);
    });
  });
});
