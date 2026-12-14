import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AccountMenu } from '@/components/components/camp';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { guardedCamps } from '@buxa/server/guardian/guardianPortal';
import { CampSwitcher } from '@/components/components/camp';
import { WorkFrame } from '@/components/views/camp';
import { TaskTopBar } from '@/components/components/kanban/topbar';
import { WorkArea } from '@/components/views/kanban';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import { teachingViewOf } from '@buxa/server/composers/shared/members/withMemberOptions';
import { listArchivedCamps } from '@/actions/camp';
import { loadNotifications } from '@buxa/server/composers/shared/notifications/loadNotifications';

/**
 * The shell for the work pages: home, tasks, projects, boards, calendar and reports.
 * It needs a session: the board acts as the signed-in person, and anyone else is sent to sign-in.
 * The task data is read from the database by the work area; the camp switcher and account menu come from the session.
 */
export default async function WorkLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  // A guardian with no camp belongs in the family area. Redirect here, on the server, before the board store (which needs a camp) starts.
  if (camp === null && (await guardedCamps(getRuntime().pool, session.user.id)).length > 0) {
    redirect(ROUTES.parent);
  }
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const archivedCamps = await listArchivedCamps();
  // An archived camp opens read-only: the store and the services refuse every write, and the page shows the banner.
  const archived = camp?.archived ?? false;
  const teaching = await teachingViewOf(camp ? toActor(session, camp) : null);
  const notifications = await loadNotifications();

  return (
    // Keyed by camp: a camp switch keeps this layout mounted, so without a new key the board store would keep the old camp's boards.
    <WorkArea key={camp?.orgId ?? 'no-camp'} user={user} campRole={camp?.role ?? null} archived={archived}>
      <WorkFrame
        role={camp?.role ?? null}
        teaching={teaching}
        archived={archived}
        topBarStart={<CampSwitcher camps={session.memberships} current={camp} archivedCamps={archivedCamps} />}
        topBarEnd={
          <TaskTopBar
            account={<AccountMenu user={session.user} hasCamp={camp !== null} />}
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
