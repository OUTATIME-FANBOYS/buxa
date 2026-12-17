import type { ReactNode } from 'react';
import { CampFrame } from '@/components/views/camp';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import {
  checkInAccessOf,
  instructorViewOf,
  withMemberOptions,
} from '@buxa/server/composers/shared/members/withMemberOptions';
import { listArchivedCamps } from '@/actions/camp';
import { loadNotifications } from '@buxa/server/composers/shared/notifications/loadNotifications';

export default async function CampLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  const teaching = await instructorViewOf(camp ? toActor(session, camp) : null);
  const checkInAccess = checkInAccessOf(camp ? await withMemberOptions(toActor(session, camp)) : null);
  const archivedCamps = await listArchivedCamps();
  const notifications = await loadNotifications();

  return (
    <CampFrame
      user={session.user}
      camps={session.memberships}
      current={camp}
      teaching={teaching}
      checkInAccess={checkInAccess}
      archivedCamps={archivedCamps}
      notifications={{ items: notifications.rows, unread: notifications.unread }}
    >
      {children}
    </CampFrame>
  );
}
