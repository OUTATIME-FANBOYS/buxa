import type { ReactNode } from 'react';
import { AccountMenu } from '@/components/components/camp';
import { AppShellProviders } from '@/components/components';
import { BRAND } from '@/config/brand';
import { getOptionalSession } from '@buxa/server/shared/session/index';

/**
 * The shell for the parent area: the brand and the signed-in person's account menu, so they can see who they are signed in as and
 * sign out. A visitor with no session sees no header; the pages that need one redirect them to sign in. Parents are not camp
 * members, so the camp header (switcher, notifications, camp menu) is not shown here.
 */
export default async function ParentLayout({ children }: { children: ReactNode }) {
  const session = await getOptionalSession();

  return (
    <AppShellProviders>
      {session ? (
        <header className="parent-header">
          <span className="brand">{BRAND.name}</span>
          <span className="parent-header-spacer" />
          <AccountMenu user={session.user} hasCamp={false} />
        </header>
      ) : null}
      {children}
    </AppShellProviders>
  );
}
