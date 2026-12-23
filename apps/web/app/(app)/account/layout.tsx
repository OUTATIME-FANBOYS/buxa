import type { ReactNode } from 'react';
import { AccountMenu, HeaderTools, Shell } from '@/components/components/camp';
import { CampSwitcher } from '@/components/components/camp';
import { AppShellProviders } from '@/components/components';
import { WorkFrame } from '@/components/views/camp';
import { TaskTopBar } from '@/components/components/kanban/topbar';
import { WorkArea } from '@/components/views/kanban';
import { ROUTES } from '@/config/routes';
import { navGroupsFor, navViewerOf, PARENT_NAV_GROUPS } from '@buxa/shared';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import { guardedCamps } from '@buxa/server/guardian/guardianPortal';
import { withMemberOptions } from '@buxa/server/composers/members/withMemberOptions';
import { listArchivedCamps } from '@/actions/camp';
import { loadHomeSwitch } from '@buxa/server/composers/home/loadHomeSwitch';
import { loadNotifications } from '@buxa/server/composers/notifications/loadNotifications';

/**
 * The shell for the profile page. It needs a session, not a camp: with no camp, the camp switcher shows its empty state and
 * the account menu hides the camp-only Settings item. Same header as the camp pages.
 */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  const homeSwitch = await loadHomeSwitch(session);
  if (camp === null) {
    // No camp: the board store has nothing to load (it reads camp data), so the page gets the plain shell. A guardian gets the
    // guardian's navigation, and anyone else gets the same navigation as the camp's first-run screen.
    const guarded = getRuntime().config.parentPortal ? await guardedCamps(getRuntime().pool, session.user.id) : [];

    return (
      <AppShellProviders>
        <Shell
          nav={guarded.length > 0 ? PARENT_NAV_GROUPS : navGroupsFor(null)}
          brandHref={guarded.length > 0 ? ROUTES.parent : ROUTES.camp}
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
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const archivedCamps = await listArchivedCamps();
  const archived = camp?.archived ?? false;
  const navViewer = navViewerOf(camp ? await withMemberOptions(toActor(session, camp)) : null, instructorPortalOn());
  const notifications = await loadNotifications();

  return (
    <WorkArea user={user} campRole={camp?.role ?? null} archived={archived}>
      <WorkFrame
        navViewer={navViewer}
        archived={archived}
        topBarStart={<CampSwitcher camps={session.memberships} current={camp} archivedCamps={archivedCamps} />}
        topBarEnd={
          <TaskTopBar
            account={<AccountMenu user={session.user} hasCamp={camp !== null} homeSwitch={homeSwitch} />}
            items={notifications.rows}
            unread={notifications.unread}
          />
        }
      >
        {children}
      </WorkFrame>
    </WorkArea>
  );
}
