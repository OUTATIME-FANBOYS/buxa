import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeFacts } from '@buxa/domain';
import { switchHomeAction } from '../home';

const h = vi.hoisted(() => ({
  getSession: vi.fn(),
  homeFactsFor: vi.fn(),
  landingContext: vi.fn(),
  rememberHome: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('@buxa/server/shared/session/index', () => ({ getSession: h.getSession }));
vi.mock('@buxa/server/composers/shared/home/landingPath', async () => {
  const actual = await vi.importActual<typeof import('@buxa/server/composers/shared/home/landingPath')>(
    '@buxa/server/composers/shared/home/landingPath',
  );

  return { ...actual, homeFactsFor: h.homeFactsFor, landingContext: h.landingContext };
});
vi.mock('@buxa/server/composers/shared/home/homePreference', async () => {
  const actual = await vi.importActual<typeof import('@buxa/server/composers/shared/home/homePreference')>(
    '@buxa/server/composers/shared/home/homePreference',
  );

  return { ...actual, rememberHome: h.rememberHome };
});

const teacherParent: HomeFacts = { camps: [{ access: 'viewer', personRoles: ['instructor'] }], guardian: true };
const landing = (home: string) => ({
  facts: { home, parentPortalOn: true, instructorPortalOn: false, selectedCamp: null },
});

describe('switchHomeAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getSession.mockResolvedValue({ user: { id: 'u-1' }, memberships: [] });
    h.homeFactsFor.mockResolvedValue(teacherParent);
    h.landingContext.mockResolvedValue(landing('family'));
  });

  it('sends a person with no session to sign-in and remembers nothing', async () => {
    h.getSession.mockResolvedValueOnce(null);
    await expect(switchHomeAction('family')).rejects.toThrow(/REDIRECT \/sign-?in|REDIRECT \/login/);
    expect(h.rememberHome).not.toHaveBeenCalled();
  });

  it('remembers a portal the person qualifies for, then goes to its landing page', async () => {
    await expect(switchHomeAction('family')).rejects.toThrow('REDIRECT /parent');
    expect(h.rememberHome).toHaveBeenCalledWith('family');
  });

  it('changes nothing for a portal the person does not qualify for', async () => {
    h.landingContext.mockResolvedValue(landing('teacher'));
    await expect(switchHomeAction('camp')).rejects.toThrow('REDIRECT');
    expect(h.rememberHome).not.toHaveBeenCalled();
  });

  it('ignores a value that is not a portal at all', async () => {
    await expect(switchHomeAction('admin' as never)).rejects.toThrow('REDIRECT');
    expect(h.rememberHome).not.toHaveBeenCalled();
  });
});
