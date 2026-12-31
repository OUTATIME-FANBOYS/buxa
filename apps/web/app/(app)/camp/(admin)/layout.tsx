import type { ReactNode } from 'react';
import { AccessEnded, AccountMenu } from '@/components/components/camp';
import { CampSwitcher } from '@/components/components/camp';
import { WorkFrame } from '@/components/views/camp';
import { TaskTopBar } from '@/components/components/kanban/topbar';
import { WorkArea } from '@/components/views/kanban';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import { withMemberOptions } from '@buxa/server/composers/members/withMemberOptions';
import { endedAccessMessage } from '@buxa/server/shared/auth/endedAccess';
import { navViewerOf } from '@buxa/shared';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { listArchivedCamps } from '@/actions/camp';
import { loadHomeSwitch } from '@buxa/server/composers/home/loadHomeSwitch';
import { assistantOn } from '@buxa/server/composers/assistant/assistantOn';
import { loadNotifications } from '@buxa/server/composers/notifications/loadNotifications';

/**
 * The shell for admin pages: team access and settings.
 * Settings reads the same browser store as the work pages (agents on or off, theme), so this shell provides it too.
 * It needs a session, like the work shell. Without a camp, each page decides what to show.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const ended = await endedAccessMessage(session);
  if (ended !== null) {
    return <AccessEnded user={session.user} message={ended} />;
  }
  const camp = await getCurrentCamp(session);
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const archivedCamps = await listArchivedCamps();
  // An archived camp opens read-only: the store and the services refuse every write, and the page shows the banner.
  const archived = camp?.archived ?? false;
  const actor = camp ? await withMemberOptions(toActor(session, camp)) : null;
  const navViewer = navViewerOf(actor, instructorPortalOn(), await assistantOn(actor));
  const notifications = await loadNotifications();
  const homeSwitch = await loadHomeSwitch(session);

  return (
    <WorkArea user={user} archived={archived}>
      <WorkFrame
        navViewer={navViewer}
        archived={archived}
        assistantOwner={camp ? `${session.user.id}:${camp.orgId}` : undefined}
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
