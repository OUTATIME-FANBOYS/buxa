'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import type { ClockFormat, User } from '@buxa/contracts';
import type { ThemePref } from '@buxa/shared';
import { browserClockFormat } from '@buxa/shared/clockPreference';
import { Avatar } from '@/components/elements';
import { Menu } from '@/components/components';
import { HOME_NAME, type Home } from '@buxa/domain';
import type { HomeSwitch } from '@buxa/server/composers/shared/home/loadHomeSwitch';
import { signOut } from '@/actions/auth';
import { switchHomeAction } from '@/actions/home';
import { updateTimeFormatAction } from '@/actions/account';
import { ROUTES } from '@/config/routes';
import { useAppearance } from './useAppearance';

const APPEARANCE: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** The name of each portal in the menu, and the icon beside its switch item. One place, so the labels cannot drift. */
export const PORTAL: Record<Home, { label: string; icon: string }> = {
  family: { label: `${HOME_NAME.family} portal`, icon: 'users' },
  teacher: { label: `${HOME_NAME.teacher} portal`, icon: 'clipboard-check' },
  camp: { label: `${HOME_NAME.camp} portal`, icon: 'camp' },
  volunteer: { label: `${HOME_NAME.volunteer} portal`, icon: 'user' },
};

/** The portals to offer: every other portal the person qualifies for. Nothing with fewer than two options, since there is nothing to switch to. */
export function switchTargets(homeSwitch: HomeSwitch | null | undefined): Home[] {
  if (!homeSwitch || homeSwitch.options.length < 2) {
    return [];
  }

  return homeSwitch.options.filter(home => home !== homeSwitch.current);
}

/**
 * The avatar menu, headed by the person's first name: Profile, Appearance and Time format (both submenus, as in Cloudflare),
 * Settings, Reports, then Sign out. Settings is the camp's page, so it shows only when a camp is selected (`hasCamp`).
 * `homeSwitch` lists the portals the person can use; when there are two or more, a "Switch to ..." item appears for each other portal.
 * Signing out is a Server Action submitted through a form.
 */
export function AccountMenu({
  user,
  hasCamp,
  homeSwitch,
}: {
  user: User;
  hasCamp: boolean;
  homeSwitch?: HomeSwitch | null;
}) {
  const [theme, setTheme] = useAppearance();
  const [, startTransition] = useTransition();
  const targets = switchTargets(homeSwitch);
  const form = useRef<HTMLFormElement>(null);
  // The browser's clock is read after mount, because the server cannot know it.
  const [browser, setBrowser] = useState<ClockFormat>('24h');
  useEffect(() => {
    setBrowser(browserClockFormat());
  }, []);
  const clock: ClockFormat = user.clockFormat ?? browser;

  return (
    <>
      <Menu
        label="Account"
        className="avatar-btn"
        trigger={<Avatar user={user} size={30} />}
        header={user.firstName}
        items={[
          { label: '', divider: true, onSelect() {} },
          { label: 'Profile', icon: 'user', href: ROUTES.account },
          {
            label: 'Appearance',
            icon: 'sun',
            submenu: APPEARANCE.map(a => ({
              label: a.label,
              checked: theme === a.value,
              onSelect: () => setTheme(a.value),
            })),
          },
          {
            label: 'Time format',
            icon: 'clock',
            submenu: [
              {
                label: '12-hour clock',
                checked: clock === '12h',
                onSelect: () => void updateTimeFormatAction({ clockFormat: '12h' }),
              },
              {
                label: '24-hour clock',
                checked: clock === '24h',
                onSelect: () => void updateTimeFormatAction({ clockFormat: '24h' }),
              },
            ],
          },
          ...(hasCamp ? [{ label: 'Settings', icon: 'settings', href: ROUTES.settings }] : []),
          ...(targets.length > 0
            ? [
                { label: '', divider: true, onSelect() {} },
                ...targets.map(home => ({
                  label: `Switch to ${PORTAL[home].label}`,
                  icon: PORTAL[home].icon,
                  onSelect: () => startTransition(() => void switchHomeAction(home)),
                })),
              ]
            : []),
          { label: '', divider: true, onSelect() {} },
          { label: 'Sign out', icon: 'logout', onSelect: () => form.current?.requestSubmit() },
        ]}
      />
      <form ref={form} action={signOut} hidden />
    </>
  );
}
