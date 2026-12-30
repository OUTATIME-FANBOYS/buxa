import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Class, Membership } from '@buxa/contracts';
import type { OnSiteTotals, VisitorDays } from '../../../attendance/AttendanceService';
import type { CampHeadcount } from '../../../people/PeopleService';
import type { Role } from '@buxa/domain';
import { settle } from '@buxa/domain';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
const session = vi.hoisted(() => ({
  current: null as null | {
    user: { id: string; email: string; name: string; firstName: string; lastName: string | null; clockFormat: null };
    memberships: Membership[];
  },
  camp: null as Membership | null,
}));
const services = vi.hoisted(() => ({
  orgs: {
    getCamp: vi.fn(() =>
      settle(() => ({
        id: 'o1',
        name: 'Lake Camp',
        slug: 'lake',
        createdAt: '2026-03-04T10:00:00Z',
        memberCount: 3,
        timezone: 'UTC',
      })),
    ),
  },
  people: { headcount: vi.fn<() => Promise<CampHeadcount>>() },
  attendance: {
    onSiteCounts: vi.fn<() => Promise<OnSiteTotals>>(),
    visitorDays: vi.fn<(actor: unknown, window: { from: string; to: string }) => Promise<VisitorDays>>(),
  },
  classes: {
    listSessions: vi.fn(() => settle(() => ({ ok: true as const, value: [] as { id: string }[] }))),
    listClasses: vi.fn<(actor: unknown, sessionId: string) => Promise<{ ok: true; value: Class[] }>>(() =>
      settle(() => ({ ok: true, value: [] })),
    ),
  },
}));

vi.mock('next/navigation', () => ({ notFound }));
const repositories = vi.hoisted(() => ({
  users: {
    isInstructorIn: vi.fn((): Promise<boolean> => settle(() => false)),
    memberOptionsOf: vi.fn((): Promise<string[]> => settle(() => [])),
    volunteerKindOf: vi.fn((): Promise<null> => settle(() => null)),
  },
}));
vi.mock('../../../shared/runtime', () => ({ getRuntime: () => ({ services, repositories }) }));
vi.mock('../../../shared/session', () => ({
  requireSession: () => settle(() => session.current),
  getCurrentCamp: () => settle(() => session.camp),
  toActor: (s: { user: { id: string } }, camp: Membership) => ({
    userId: s.user.id,
    orgId: camp.orgId,
    role: camp.role,
  }),
}));

const { checkInsPerDay, daysBefore, loadCampHome, CHART_DAYS } = await import('../campHome');

const session_ = (id: string, sessionId: string, startsAt: string, location = 'Range 2'): Class =>
  ({
    id,
    sessionId,
    sessionName: `Session ${sessionId}`,
    name: `Class ${sessionId}`,
    startsAt,
    endsAt: startsAt,
    location,
    instructorIds: [],
    instructors: [],
    capacity: 10,
  }) as unknown as Class;

const as = (role: Role) => {
  const camp: Membership = { orgId: 'o1', role, name: 'Lake Camp', slug: 'lake' };
  session.current = {
    user: {
      id: 'u1',
      email: 'priya@example.com',
      name: 'Priya Nair',
      firstName: 'Priya',
      lastName: 'Nair',
      clockFormat: null,
    },
    memberships: [camp],
  };
  session.camp = camp;
};

/** The UTC day of an instant, which is the camp's day in these tests (the org timezone is UTC). */
const TODAY = new Date().toISOString().slice(0, 10);
/** The day `n` days before today. */
const dayOf = (n: number) => daysBefore(TODAY, n);
const HEADCOUNT: CampHeadcount = { people: 3, staff: 1, membership: { valid: 2, notStarted: 0, expired: 1, none: 0 } };

beforeEach(() => {
  vi.clearAllMocks();
  services.people.headcount.mockResolvedValue(HEADCOUNT);
  services.attendance.onSiteCounts.mockResolvedValue({ total: 1, staff: 0, minors: 0 });
  services.attendance.visitorDays.mockResolvedValue({ days: [], complete: true });
});

describe('loadCampHome', () => {
  it('reads the camp facts through the services as the actor', async () => {
    as('staff');
    const home = await loadCampHome();
    expect(services.orgs.getCamp).toHaveBeenCalledWith({ userId: 'u1', orgId: 'o1', role: 'staff' });
    const { checkInsByDay, ...facts } = home;
    expect(checkInsByDay?.complete).toBe(true);
    expect(checkInsByDay?.days).toEqual(expect.any(Array));
    expect(facts).toEqual({
      campId: 'o1',
      name: 'Lake Camp',
      firstName: 'Priya',
      canRename: false,
      people: 3,
      onSite: 1,
      checkedInToday: 0,
      validMemberships: 2,
      upcomingSessions: [],
      onSiteByAge: { adults: 1, minors: 0 },
      membershipStatus: { valid: 2, notStarted: 0, expired: 1, none: 0 },
    });
  });

  it('asks for the whole chart window and reads today from its last day', async () => {
    as('staff');
    services.attendance.visitorDays.mockResolvedValue({
      days: [{ date: dayOf(0), count: 2, minors: 1 }],
      complete: true,
    });
    const home = await loadCampHome();
    expect(home.checkedInToday).toBe(2);
    expect(home.checkInsByDay?.days[CHART_DAYS - 1]).toEqual({ date: dayOf(0), count: 2, minors: 1 });
    expect(services.attendance.visitorDays.mock.calls[0]?.[1]).toEqual({ from: dayOf(CHART_DAYS - 1), to: dayOf(0) });
  });

  it('gives no check-in chart, no age split and no membership counts to a viewer who may not read them', async () => {
    as('viewer');
    services.people.headcount.mockResolvedValue({ ...HEADCOUNT, membership: null });
    const home = await loadCampHome();
    expect(home.people).toBe(3);
    expect(home.onSite).toBeNull();
    expect(home.checkedInToday).toBeNull();
    expect(home.checkInsByDay).toBeNull();
    expect(home.onSiteByAge).toBeNull();
    expect(home.membershipStatus).toBeNull();
    expect(home.validMemberships).toBeNull();
  });

  it('lists the next sessions across classes, soonest first, and drops past ones', async () => {
    as('staff');
    services.classes.listSessions.mockResolvedValue({ ok: true, value: [{ id: 'k1' }, { id: 'k2' }] });
    services.classes.listClasses.mockImplementation((_actor, sessionId) =>
      settle(() => ({
        ok: true as const,
        value:
          sessionId === 'k1'
            ? [session_('s-late', 'k1', '2999-01-03T09:00:00Z'), session_('s-past', 'k1', '2000-01-01T09:00:00Z')]
            : [session_('s-soon', 'k2', '2999-01-02T09:00:00Z', 'Lake')],
      })),
    );
    const home = await loadCampHome();
    expect(home.upcomingSessions?.map(s => s.id)).toEqual(['s-soon', 's-late']);
    expect(home.upcomingSessions?.[0]).toEqual({
      id: 's-soon',
      className: 'Class k2',
      startsAt: '2999-01-02T09:00:00Z',
      location: 'Lake',
    });
  });

  it.each([
    ['owner', true],
    ['admin', true],
    ['staff', false],
    ['viewer', false],
  ] as const)('%s may rename the camp: %s', async (role, canRename) => {
    as(role);
    expect((await loadCampHome()).canRename).toBe(canRename);
  });

  it('answers not-found when there is no camp', async () => {
    as('owner');
    session.camp = null;
    await expect(loadCampHome()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('checkInsPerDay', () => {
  it('returns one day per entry of the window, oldest first, ending on today, with zeros for quiet days', () => {
    const series = checkInsPerDay(
      { days: [{ date: '2026-11-16', count: 4, minors: null }], complete: true },
      '2026-11-17',
      false,
    );
    expect(series.days).toHaveLength(CHART_DAYS);
    expect(series.days[0].date).toBe(daysBefore('2026-11-17', CHART_DAYS - 1));
    expect(series.days.at(-2)).toEqual({ date: '2026-11-16', count: 4, minors: null });
    expect(series.days.at(-1)).toEqual({ date: '2026-11-17', count: 0, minors: null });
    expect(series.complete).toBe(true);
  });

  it('keeps the complete flag it was given, and shows a zero split where minors may be seen', () => {
    const series = checkInsPerDay({ days: [], complete: false }, '2026-11-17', true);
    expect(series.complete).toBe(false);
    expect(series.days.at(-1)).toEqual({ date: '2026-11-17', count: 0, minors: 0 });
  });
});

describe('daysBefore', () => {
  it('steps back across month and year boundaries', () => {
    expect(daysBefore('2027-01-02', 3)).toBe('2026-12-30');
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
  });
});
