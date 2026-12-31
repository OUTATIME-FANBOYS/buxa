import type { ReactNode } from 'react';
import { AccessEnded } from '@/components/components/camp';
import { CampFrame } from '@/components/views/camp';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import { withMemberOptions } from '@buxa/server/composers/members/withMemberOptions';
import { endedAccessMessage } from '@buxa/server/shared/auth/endedAccess';
import { navViewerOf } from '@buxa/shared';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { listArchivedCamps } from '@/actions/camp';
import { loadHomeSwitch } from '@buxa/server/composers/home/loadHomeSwitch';
import { assistantOn } from '@buxa/server/composers/assistant/assistantOn';
import { loadNotifications } from '@buxa/server/composers/notifications/loadNotifications';

export default async function CampLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const ended = await endedAccessMessage(session);
  if (ended !== null) {
    return <AccessEnded user={session.user} message={ended} />;
  }
  const camp = await getCurrentCamp(session);
  const actor = camp ? await withMemberOptions(toActor(session, camp)) : null;
  const navViewer = navViewerOf(actor, instructorPortalOn(), await assistantOn(actor));
  const archivedCamps = await listArchivedCamps();
  const notifications = await loadNotifications();
  const homeSwitch = await loadHomeSwitch(session);

  return (
    <CampFrame
      user={session.user}
      camps={session.memberships}
      current={camp}
      navViewer={navViewer}
      homeSwitch={homeSwitch}
      archivedCamps={archivedCamps}
      notifications={{ items: notifications.rows, unread: notifications.unread }}
    >
      {children}
    </CampFrame>
  );
}
