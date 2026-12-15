import type { ReactNode } from 'react';
import { AccountMenu, HeaderTools, Shell } from '@/components/components/camp';
import { AppShellProviders } from '@/components/components';
import { ROUTES } from '@/config/routes';
import { PARENT_NAV_GROUPS } from '@buxa/shared';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getOptionalSession } from '@buxa/server/shared/session/index';
import { guardedCamps } from '@buxa/server/guardian/guardianPortal';

/**
 * The guardian's area inside the app shell: the same sidebar, top bar and account menu as the camp, with the guardian's navigation
 * (My children, Schedule, Attendance) and no staff screens. A visitor with no session gets the bare page (the link page sends them
 * to sign in). A signed-in person with no guardian link still gets the shell; their pages show the empty state.
 */
export default async function ParentLayout({ children }: { children: ReactNode }) {
  const session = await getOptionalSession();
  if (!session) {
    return <AppShellProviders>{children}</AppShellProviders>;
  }
  const camps = await guardedCamps(getRuntime().pool, session.user.id);
  const label = camps[0]?.name ?? 'Your family';

  return (
    <AppShellProviders>
      <Shell
        nav={PARENT_NAV_GROUPS}
        brandHref={ROUTES.parent}
        topBarStart={<span>{label}</span>}
        topBarEnd={
          <>
            <HeaderTools items={[]} unread={0} />
            <AccountMenu user={session.user} hasCamp={false} />
          </>
        }
      >
        {children}
      </Shell>
    </AppShellProviders>
  );
}
