import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountMenu } from '@/components/components/camp';
import { PORTAL, switchTargets } from '@/components/components/camp/AccountMenu';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/shared/auth/signOut', () => ({ signOut: () => settle(() => undefined) }));
vi.mock('@/actions/home', () => ({ switchHomeAction: () => Promise.resolve() }));
vi.mock('@/actions/account', () => ({
  updateTimeFormatAction: () => Promise.resolve({ status: 'success', message: '' }),
}));
vi.mock('@buxa/middleware/providers/providers', () => ({
  useStore: () => ({ s: { ui: { theme: 'system' } }, actions: { setTheme: () => undefined } }),
}));

describe('AccountMenu', () => {
  it('is an Account menu on the user’s avatar, with a hidden sign-out form', () => {
    const user = {
      id: 'u-1',
      name: 'Rosa Delgado',
      firstName: 'Rosa',
      lastName: 'Delgado',
      email: 'rosa@example.com',
      clockFormat: null,
    };
    const html = renderToStaticMarkup(<AccountMenu user={user} hasCamp />);
    expect(html).toContain('aria-label="Account"');
    expect(html).toMatch(/class="[^"]*\bavatar-btn\b[^"]*"/);
    expect(html).toMatch(/<form[^>]*hidden=""/);
    expect(html).not.toContain('rosa@example.com');
  });

  describe('portal switch', () => {
    const user = {
      id: 'u-1',
      name: 'Rosa Delgado',
      firstName: 'Rosa',
      lastName: 'Delgado',
      email: 'r@example.com',
      clockFormat: null,
    };

    it('names each portal once, in one constant', () => {
      expect(Object.values(PORTAL).map(p => p.label)).toEqual([
        'Family portal',
        'Instructor portal',
        'Camp portal',
        'Participant portal',
      ]);
    });

    it('offers only the portals other than the current one, and nothing with fewer than two', () => {
      expect(switchTargets(null)).toEqual([]);
      expect(switchTargets(undefined)).toEqual([]);
      expect(switchTargets({ current: 'camp', options: ['camp'] })).toEqual([]);
      expect(switchTargets({ current: 'family', options: ['camp', 'family'] })).toEqual(['camp']);
      expect(switchTargets({ current: 'camp', options: ['camp', 'teacher', 'family'] })).toEqual(['teacher', 'family']);
    });

    it('renders the menu with the switch wired in without breaking the account trigger', () => {
      const html = renderToStaticMarkup(
        <AccountMenu user={user} hasCamp homeSwitch={{ current: 'family', options: ['camp', 'family'] }} />,
      );
      expect(html).toContain('aria-label="Account"');
    });
  });
});
