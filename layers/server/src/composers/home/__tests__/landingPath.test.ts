import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@buxa/shared/config/routes';
import type { CampMembership, Session } from '../../../shared/auth/session';
import { landingPath, PARENT_HOME } from '../landingPath';

const h = vi.hoisted(() => ({
  isInstructorIn: vi.fn(),
  guardedCamps: vi.fn(),
  getCurrentCamp: vi.fn(),
  /** The instructor person role and member options the selected camp's actor is loaded with. */
  instructor: false,
  options: [] as string[],
  parentPortal: true,
  /** The portal stored in the buxa-home cookie. */
  preferred: null as string | null,
}));
vi.mock('../../../shared/runtime', () => ({
  getRuntime: () => ({
    repositories: { users: { isInstructorIn: h.isInstructorIn } },
    pool: {},
    config: { parentPortal: h.parentPortal },
  }),
}));
vi.mock('../homePreference', () => ({ preferredHome: () => Promise.resolve(h.preferred) }));
vi.mock('../../../guardian/guardianPortal', () => ({ guardedCamps: h.guardedCamps }));
vi.mock('../../../shared/session/index', () => ({
  getCurrentCamp: h.getCurrentCamp,
  toActor: (_session: Session, camp: CampMembership) => ({ orgId: camp.orgId, role: camp.role }),
}));
vi.mock('../../members/withMemberOptions', () => ({
  withMemberOptions: (actor: { orgId: string; role: string }) =>
    Promise.resolve({ ...actor, instructor: h.instructor, options: h.options }),
}));

const session = (memberships: { orgId: string; role: 'owner' | 'admin' | 'staff' | 'viewer' }[]): Session => ({
  user: { id: 'u-1', name: 'Ada', email: 'ada@example.com' } as Session['user'],
  memberships: memberships.map(m => ({ ...m, name: `Camp ${m.orgId}`, slug: m.orgId })),
});
const camp = (orgId: string, role: CampMembership['role']): CampMembership => ({
  orgId,
  role,
  name: `Camp ${orgId}`,
  slug: orgId,
  archived: false,
});

describe('landingPath (the adapter around landingFor)', () => {
  const savedInstructorFlag = process.env.BUXA_INSTRUCTOR_PORTAL;

  beforeEach(() => {
    h.isInstructorIn.mockReset().mockResolvedValue(false);
    h.guardedCamps.mockReset().mockResolvedValue([]);
    h.getCurrentCamp.mockReset().mockResolvedValue(null);
    h.instructor = false;
    h.options = [];
    h.parentPortal = true;
  });

  afterEach(() => {
    if (savedInstructorFlag === undefined) {
      delete process.env.BUXA_INSTRUCTOR_PORTAL;
    } else {
      process.env.BUXA_INSTRUCTOR_PORTAL = savedInstructorFlag;
    }
  });

  it('sends a signed-out visitor to the camp home', async () => {
    expect(await landingPath(null)).toBe(ROUTES.camp);
  });

  it('sends a staff member to the camp home', async () => {
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'staff'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'staff' }]))).toBe(ROUTES.camp);
  });

  it('sends a guardian with no camp access to the family area when PARENT_PORTAL is on, and reads the guardian link', async () => {
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    expect(await landingPath(session([]))).toBe(PARENT_HOME);
    expect(h.guardedCamps).toHaveBeenCalledWith({}, 'u-1');
  });

  it('sends a guardian with no camp access to the camp home when PARENT_PORTAL is off (the family area would be not found)', async () => {
    h.parentPortal = false;
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    expect(await landingPath(session([]))).toBe(ROUTES.camp);
  });

  it('keeps a staff member on the camp home, and still reads the guardian link (the family portal is a switch away)', async () => {
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'staff'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'staff' }]))).toBe(ROUTES.camp);
    expect(h.guardedCamps).toHaveBeenCalledWith({}, 'u-1');
  });

  it('sends a guardian who only has viewer access to the family area: viewer is not staff-level, so the camp home is not theirs by default', async () => {
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(PARENT_HOME);
  });

  it('sends a guardian who also has staff access to the camp home by default (camp comes first)', async () => {
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'staff'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'staff' }]))).toBe(ROUTES.camp);
  });

  it('sends a person with no guardian link and no camp access to the camp home', async () => {
    expect(await landingPath(session([]))).toBe(ROUTES.camp);
  });

  it('sends a teacher with viewer access to My classes, in a camp where they teach', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = ['projects.read'];
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.myClasses);
  });

  it('keeps a teacher on the camp home when the camp they have selected is not one they teach in', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = false;
    h.options = ['projects.read'];
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-2', 'viewer'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.camp);
  });

  it('a teacher with staff access in any camp goes to the camp home, not My classes', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = ['projects.read'];
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    const s = session([
      { orgId: 'o-1', role: 'viewer' },
      { orgId: 'o-2', role: 'staff' },
    ]);
    expect(await landingPath(s)).toBe(ROUTES.camp);
  });

  it('a teacher in the instructor view without projects.read goes to My classes (the work gate)', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = [];
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.myClasses);
  });

  it('sends a teacher in the instructor view to the teacher home (the portal) when BUXA_INSTRUCTOR_PORTAL is on', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = ['projects.read'];
    h.getCurrentCamp.mockResolvedValue(camp('o-1', 'viewer'));
    process.env.BUXA_INSTRUCTOR_PORTAL = 'on';
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.portal);
  });

  it('sends a teacher without board access to the teacher home when BUXA_INSTRUCTOR_PORTAL is on', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = [];
    h.getCurrentCamp.mockResolvedValue(camp('o-1', 'viewer'));
    process.env.BUXA_INSTRUCTOR_PORTAL = 'on';
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.portal);
  });

  it('keeps a teacher on My classes when BUXA_INSTRUCTOR_PORTAL is off, and only the exact value "on" turns it on', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.instructor = true;
    h.options = ['projects.read'];
    h.getCurrentCamp.mockResolvedValue(camp('o-1', 'viewer'));
    const s = session([{ orgId: 'o-1', role: 'viewer' }]);

    delete process.env.BUXA_INSTRUCTOR_PORTAL;
    expect(await landingPath(s)).toBe(ROUTES.myClasses);
    process.env.BUXA_INSTRUCTOR_PORTAL = '1';
    expect(await landingPath(s)).toBe(ROUTES.myClasses);
    process.env.BUXA_INSTRUCTOR_PORTAL = 'on';
    expect(await landingPath(s)).toBe(ROUTES.portal);
  });
});
