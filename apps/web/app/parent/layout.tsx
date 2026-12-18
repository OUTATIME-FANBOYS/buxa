import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { AccountMenu, HeaderTools, Shell } from '@/components/components/camp';
import { AppShellProviders } from '@/components/components';
import { ROUTES } from '@/config/routes';
import { PARENT_NAV_GROUPS } from '@buxa/shared';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getOptionalSession } from '@buxa/server/shared/session/index';
import { loadHomeSwitch } from '@buxa/server/composers/shared/home/loadHomeSwitch';
import { guardedCamps } from '@buxa/server/guardian/guardianPortal';

/**
 * The guardian's area inside the app shell: the same sidebar, top bar and account menu as the camp, with the guardian's navigation
 * (My children, Schedule, Attendance) and no staff screens. A visitor with no session gets the bare page (the link page sends them
 * to sign in). A signed-in person with no guardian link still gets the shell; their pages show the empty state.
 */
export default async function ParentLayout({ children }: { children: ReactNode }) {
  // The portal is behind PARENT_PORTAL (config, off by default): off, every /parent route is not found.
  if (!getRuntime().config.parentPortal) {
    notFound();
  }
  const session = await getOptionalSession();
  if (!session) {
    return <AppShellProviders>{children}</AppShellProviders>;
  }
  const camps = await guardedCamps(getRuntime().pool, session.user.id);
  const label = camps[0]?.name ?? 'Your family';
  const homeSwitch = await loadHomeSwitch(session);

  return (
    <AppShellProviders>
      <Shell
        nav={PARENT_NAV_GROUPS}
        brandHref={ROUTES.parent}
        topBarStart={<span>{label}</span>}
        topBarEnd={
          <>
            <HeaderTools items={[]} unread={0} />
            <AccountMenu user={session.user} hasCamp={false} homeSwitch={homeSwitch} />
          </>
        }
      >
        {children}
      </Shell>
    </AppShellProviders>
  );
}
