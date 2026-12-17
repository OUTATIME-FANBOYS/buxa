import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@buxa/shared/config/routes';
import type { CampMembership, Session } from '../../../../shared/auth/session';
import { landingPath, PARENT_HOME } from '../landingPath';

const h = vi.hoisted(() => ({
  isInstructorIn: vi.fn(),
  guardedCamps: vi.fn(),
  getCurrentCamp: vi.fn(),
  instructorViewOf: vi.fn(),
}));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({ repositories: { users: { isInstructorIn: h.isInstructorIn } }, pool: {} }),
}));
vi.mock('../../../../guardian/guardianPortal', () => ({ guardedCamps: h.guardedCamps }));
vi.mock('../../../../shared/session/index', () => ({
  getCurrentCamp: h.getCurrentCamp,
  toActor: (_session: Session, camp: CampMembership) => ({ orgId: camp.orgId, role: camp.role }),
}));
vi.mock('../../members/withMemberOptions', () => ({ instructorViewOf: h.instructorViewOf }));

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

describe('landingPath', () => {
  beforeEach(() => {
    h.isInstructorIn.mockReset().mockResolvedValue(false);
    h.guardedCamps.mockReset().mockResolvedValue([]);
    h.getCurrentCamp.mockReset().mockResolvedValue(null);
    h.instructorViewOf.mockReset().mockResolvedValue(false);
  });

  it('sends a signed-out visitor to the camp home', async () => {
    expect(await landingPath(null)).toBe(ROUTES.camp);
  });

  it('sends a staff member to the camp home', async () => {
    expect(await landingPath(session([{ orgId: 'o-1', role: 'staff' }]))).toBe(ROUTES.camp);
  });

  it('sends a guardian with no camp access to the family area, and reads the guardian link', async () => {
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    expect(await landingPath(session([]))).toBe(PARENT_HOME);
    expect(h.guardedCamps).toHaveBeenCalledWith({}, 'u-1');
  });

  it('keeps a guardian who has camp access on the camp home, and does not read the guardian link', async () => {
    h.guardedCamps.mockResolvedValueOnce([{ orgId: 'o-1', name: 'Camp' }]);
    expect(await landingPath(session([{ orgId: 'o-1', role: 'staff' }]))).toBe(ROUTES.camp);
    expect(h.guardedCamps).not.toHaveBeenCalled();
  });

  it('sends a person with no guardian link and no camp access to the camp home', async () => {
    expect(await landingPath(session([]))).toBe(ROUTES.camp);
  });

  it('sends a teacher with viewer access to My classes, in a camp where they teach', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    const s = session([{ orgId: 'o-1', role: 'viewer' }]);
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    h.instructorViewOf.mockResolvedValueOnce(true);
    expect(await landingPath(s)).toBe(ROUTES.myClasses);
    expect(h.instructorViewOf).toHaveBeenCalledWith({ orgId: 'o-1', role: 'viewer' });
  });

  it('keeps a teacher on the camp home when the camp they have selected is not one they teach in', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-2', 'viewer'));
    h.instructorViewOf.mockResolvedValueOnce(false);
    expect(await landingPath(session([{ orgId: 'o-1', role: 'viewer' }]))).toBe(ROUTES.camp);
  });

  it('a teacher with staff access in any camp goes to the camp home, not My classes', async () => {
    h.isInstructorIn.mockResolvedValue(true);
    h.getCurrentCamp.mockResolvedValueOnce(camp('o-1', 'viewer'));
    h.instructorViewOf.mockResolvedValueOnce(true);
    const s = session([
      { orgId: 'o-1', role: 'viewer' },
      { orgId: 'o-2', role: 'staff' },
    ]);
    expect(await landingPath(s)).toBe(ROUTES.camp);
    expect(h.instructorViewOf).not.toHaveBeenCalled();
  });
});
