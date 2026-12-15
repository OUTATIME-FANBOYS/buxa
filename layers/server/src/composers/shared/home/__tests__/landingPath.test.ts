import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@buxa/shared/config/routes';
import type { Session } from '../../../../shared/auth/session';
import { landingPath, PARENT_HOME } from '../landingPath';

const h = vi.hoisted(() => ({
  isInstructorIn: vi.fn(),
  guardedCamps: vi.fn(),
}));
vi.mock('../../../../shared/runtime', () => ({
  getRuntime: () => ({ repositories: { users: { isInstructorIn: h.isInstructorIn } }, pool: {} }),
}));
vi.mock('../../../../guardian/guardianPortal', () => ({ guardedCamps: h.guardedCamps }));

const session = (memberships: { orgId: string; role: 'owner' | 'admin' | 'staff' | 'viewer' }[]): Session => ({
  user: { id: 'u-1', name: 'Ada', email: 'ada@example.com' } as Session['user'],
  memberships: memberships.map(m => ({ ...m, name: `Camp ${m.orgId}`, slug: m.orgId })),
});

describe('landingPath', () => {
  beforeEach(() => {
    h.isInstructorIn.mockReset().mockResolvedValue(false);
    h.guardedCamps.mockReset().mockResolvedValue([]);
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
});
