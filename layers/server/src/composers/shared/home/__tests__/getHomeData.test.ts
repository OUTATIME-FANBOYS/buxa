import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, OrgAccess } from '@buxa/domain';
import type { LandingFacts } from '@buxa/domain';

const h = vi.hoisted(() => ({
  ctx: null as null | { facts: LandingFacts; access: OrgAccess | null; actor: Actor | null },
  campHome: vi.fn(),
  kanbanBoards: [] as { id: string; name: string; columns?: { id: string; kind: string }[] }[],
  kanbanTasks: [] as unknown[],
  sessions: [] as { id: string }[],
  roster: [] as { camperId: string; name: string; age: number | null }[],
  rosterRefused: false,
  rosterCalls: [] as string[],
  sessionsOk: true,
  classesBySession: new Map<string, unknown[]>(),
  groupsOk: true,
  groups: null as null | Record<string, unknown>,
  onSite: [] as { person: { roles: string[] } }[],
  people: [] as { roles: string[]; archived: boolean }[],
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
vi.mock('../../../operations/groups/loadGroupsPage', () => ({
  loadSessionGroups: (_actor: unknown, sessionId: string) =>
    Promise.resolve(
      h.groupsOk && h.groups ? { ok: true, value: { ...h.groups, sessionId } } : { ok: false, reason: 'forbidden' },
    ),
}));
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
      attendance: { onSite: () => Promise.resolve(h.onSite) },
      people: { list: () => Promise.resolve(h.people) },
      classes: {
        listSessions: () => Promise.resolve(h.sessionsOk ? { ok: true, value: h.sessions } : { ok: false }),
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
const SESSION = {
  id: 's1',
  name: 'Summer',
  status: 'live',
  archivedAt: null,
  startsOn: '2027-01-04',
  endsOn: '2027-03-01',
};
const CLASS = {
  id: 'c0',
  sessionId: 's1',
  name: 'Clay',
  seriesId: 'series-clay',
  capacity: 10,
  seatsTaken: 4,
  waitlisted: 0,
  location: 'Studio',
  occurrenceStatus: 'active',
};
const addHour = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString();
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
  h.kanbanBoards = [
    {
      id: 'b1',
      name: 'Board one',
      columns: [
        { id: 'col-open', kind: 'open' },
        { id: 'col-active', kind: 'active' },
        { id: 'col-done', kind: 'done' },
      ],
    },
  ];
  h.kanbanTasks = [];
  h.sessionsOk = true;
  h.sessions = [SESSION];
  h.groupsOk = true;
  h.groups = null;
  h.onSite = [];
  h.people = [];
  h.classesBySession = new Map([
    [
      's1',
      [
        { id: 'mon', name: 'Clay', startsAt: '2027-01-11T17:00:00.000Z', location: 'Studio' }, // Mon 9:00 Los Angeles
        { id: 'fri', name: 'Film', startsAt: '2027-01-15T17:00:00.000Z', location: 'Hall' },
      ].map(c => ({ ...CLASS, ...c, endsAt: addHour(c.startsAt) })),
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
        facts: {
          home: 'camp',
          parentPortalOn: true,
          instructorPortalOn: false,
          selectedCamp: { instructorView: false, projectsRead: true },
        },
        access: 'owner',
        actor: actor('owner'),
      },
      'admin',
    ],
    [
      'plain viewer gets the camp shape with no check-in or tasks keys',
      {
        facts: {
          home: 'camp',
          parentPortalOn: true,
          instructorPortalOn: false,
          selectedCamp: { instructorView: false, projectsRead: true },
        },
        access: 'viewer',
        actor: actor('viewer'),
      },
      'camp',
    ],
    [
      'teacher gets the teacher shape',
      {
        facts: {
          home: 'teacher',
          parentPortalOn: true,
          instructorPortalOn: false,
          selectedCamp: { instructorView: true, projectsRead: true },
        },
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
      facts: {
        home: 'camp',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: false, projectsRead: true },
      },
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
      upcomingClasses: [
        { id: 'mon', className: 'Clay', day: 'Mon 11 Jan', time: '09:00–10:00', location: 'Studio' },
        { id: 'fri', className: 'Film', day: 'Fri 15 Jan', time: '09:00–10:00', location: 'Hall' },
      ],
      tasks: { open: 1, overdue: 1, dueSoon: 0, rows: [{ id: 't1', title: 'Paint' }] },
    });
    expect(data).toHaveProperty('checkInsByDay');
  });

  it('teacher without a board (no projects.read): no tasks, and no check-in card without the option', async () => {
    h.ctx = {
      facts: {
        home: 'teacher',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: true, projectsRead: false },
      },
      access: 'viewer',
      actor: actor('viewer', { instructor: true, options: [] }),
    };
    const data = await getHomeData(session);
    expect(data).toMatchObject({ kind: 'teacher', tasks: null, canCheckIn: false });
  });

  it('teacher: today, next and this-week are split by the camp day, not the server or browser zone', async () => {
    h.ctx = {
      facts: {
        home: 'teacher',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: true, projectsRead: true },
      },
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
    h.ctx = {
      facts: { home: 'family', parentPortalOn: true, instructorPortalOn: false, selectedCamp: null },
      access: null,
      actor: null,
    };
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
    h.ctx = {
      facts: { home: 'camp', parentPortalOn: true, instructorPortalOn: false, selectedCamp: null },
      access: null,
      actor: null,
    };
    expect(await getHomeData(session)).toBeNull();
  });

  describe('teacher home: child details', () => {
    const teacher = {
      facts: {
        home: 'teacher',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: true, projectsRead: true },
      },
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

describe('getHomeData admin needs attention, session health and tasks', () => {
  const adminCtx = () => ({
    facts: {
      home: 'camp' as const,
      parentPortalOn: true,
      instructorPortalOn: false,
      selectedCamp: { instructorView: false, projectsRead: true },
    },
    access: 'admin' as const,
    actor: actor('admin'),
  });
  const task = (id: string, extra: Record<string, unknown>) => ({
    id,
    boardId: 'b1',
    title: `Task ${id}`,
    due: null,
    columnId: 'col-open',
    assigneeId: null,
    archived: false,
    completedAt: null,
    childTextHidden: false,
    childMentions: [],
    ...extra,
  });

  it('shows staffing, placement, waitlist and task items, in card order, with the total', async () => {
    h.ctx = adminCtx();
    h.groups = {
      groups: [{ id: 'g1', name: 'Seniors', capacity: 8, ratioCampers: 4, staff: 0 }],
      assignments: [{ personId: 'p2', role: 'camper' }],
      campers: [
        { id: 'p1', name: 'Ava', fittingGroupIds: [] },
        { id: 'p2', name: 'Ben', fittingGroupIds: ['g1'] },
      ],
    };
    h.classesBySession = new Map([
      ['s1', [{ ...CLASS, id: 'w1', name: 'Swim Stars', seatsTaken: 8, waitlisted: 5, capacity: 10 }]],
    ]);
    h.kanbanTasks = [
      task('late', { due: '2027-01-09', columnId: 'col-open' }),
      task('soon', { due: '2027-01-13', columnId: 'col-active', assigneeId: 'u-9' }),
    ];
    const data = await getHomeData(session);
    expect((data as { attention: unknown }).attention).toEqual({
      total: 5,
      items: [
        {
          id: 'staffing:g1',
          kind: 'staffing',
          title: 'Seniors needs 2 more staff at full capacity',
          subtitle: 'Summer · 0 assigned',
          action: 'Add staff',
          href: '/camp/sessions/s1/groups',
        },
        {
          id: 'placement:s1',
          kind: 'placement',
          title: '1 camper is not placed in a group',
          subtitle: 'Summer · 1 need an age override',
          action: 'Open Placement',
          href: '/camp/sessions/s1/placement',
        },
        {
          id: 'waitlist:series-clay',
          kind: 'waitlist',
          title: '2 waitlisted campers can now enrol',
          subtitle: 'Swim Stars · Summer',
          action: 'Review',
          href: '/camp/sessions/s1',
        },
        {
          id: 'task:late',
          kind: 'task',
          title: 'Task late',
          subtitle: 'Board one · Overdue 1 day',
          action: 'Open task',
          href: '/camp/boards/b1',
        },
        {
          id: 'task:soon',
          kind: 'task',
          title: 'Task soon',
          subtitle: 'Board one · Due in 3 days',
          action: 'Open task',
          href: '/camp/boards/b1',
        },
      ],
    });
  });

  it('caps the card at five rows but keeps the full total', async () => {
    h.ctx = adminCtx();
    h.kanbanTasks = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => task(id, { due: `2027-01-0${i + 1}` }));
    const data = await getHomeData(session);
    const attention = (data as { attention: { total: number; items: unknown[] } }).attention;
    expect(attention.total).toBe(6);
    expect(attention.items).toHaveLength(5);
  });

  it('is empty (total 0) when nothing needs attention, so the card is removed', async () => {
    h.ctx = adminCtx();
    h.groups = { groups: [], assignments: [], campers: [] };
    const data = await getHomeData(session);
    expect((data as { attention: unknown }).attention).toEqual({ total: 0, items: [] });
  });

  it('a restricted task is shown as hidden, with no title in the result', async () => {
    h.ctx = adminCtx();
    h.kanbanTasks = [
      task('kid', { due: '2027-01-09', childTextHidden: true, childMentions: [{ personId: 'p', name: 'Ava' }] }),
    ];
    const data = await getHomeData(session);
    const item = (data as { attention: { items: unknown[] } }).attention.items[0];
    expect(item).toMatchObject({ title: 'Task hidden', subtitle: 'Mentions a child. Needs child details access.' });
    expect(JSON.stringify(data)).not.toContain('Ava');
  });

  it('session health: places, filled and waitlist count each series once, and unplaced comes from the placement pool', async () => {
    h.ctx = adminCtx();
    h.classesBySession = new Map([
      [
        's1',
        [
          {
            ...CLASS,
            id: 'd1',
            capacity: 50,
            seatsTaken: 38,
            waitlisted: 5,
            endsAt: addHour('2027-01-11T17:00:00.000Z'),
          },
          {
            ...CLASS,
            id: 'd2',
            capacity: 50,
            seatsTaken: 38,
            waitlisted: 5,
            startsAt: '2027-01-12T17:00:00.000Z',
            endsAt: addHour('2027-01-12T17:00:00.000Z'),
          },
        ],
      ],
    ]);
    h.groups = { groups: [{ id: 'g1' }], assignments: [], campers: [{ id: 'p1', fittingGroupIds: ['g1'] }] };
    const data = await getHomeData(session);
    expect((data as { sessionHealth: unknown }).sessionHealth).toEqual([
      {
        sessionId: 's1',
        name: 'Summer',
        href: '/camp/sessions/s1',
        places: 50,
        filled: 38,
        waitlisted: 5,
        unplaced: 1,
      },
    ]);
  });

  it('staff on site counts staff roles only, against the staff the camp has', async () => {
    h.ctx = adminCtx();
    h.onSite = [{ person: { roles: ['instructor'] } }, { person: { roles: ['camper'] } }];
    h.people = [
      { roles: ['organizer'], archived: false },
      { roles: ['camper'], archived: false },
      { roles: ['admin_staff'], archived: true },
    ];
    const data = await getHomeData(session);
    expect((data as { staffOnSite: unknown }).staffOnSite).toEqual({ onSite: 1, total: 1 });
  });

  it('a staff member who cannot read sessions gets no classes, session health or class rows, but keeps their tasks', async () => {
    h.ctx = {
      facts: {
        home: 'camp',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: false, projectsRead: true },
      },
      access: 'staff',
      actor: actor('staff'),
    };
    h.sessionsOk = false;
    h.kanbanTasks = [task('late', { due: '2027-01-09' })];
    const data = await getHomeData(session);
    expect(data).toMatchObject({
      kind: 'admin',
      classesRunning: null,
      sessionHealth: [],
      upcomingClasses: null,
      attention: { total: 1, items: [{ kind: 'task' }] },
      tasks: { open: 1, toDo: 1, inProgress: 0 },
    });
  });

  it('a plain viewer gets only today and the upcoming classes', async () => {
    h.ctx = {
      facts: {
        home: 'camp',
        parentPortalOn: true,
        instructorPortalOn: false,
        selectedCamp: { instructorView: false, projectsRead: true },
      },
      access: 'viewer',
      actor: actor('viewer'),
    };
    const data = await getHomeData(session);
    expect(Object.keys(data as object).sort()).toEqual(['camp', 'firstName', 'kind', 'today', 'upcomingClasses']);
  });
});
