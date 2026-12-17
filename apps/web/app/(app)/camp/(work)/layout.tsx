import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { authorize } from '@buxa/domain';
import { AccountMenu } from '@/components/components/camp';
import { CampSwitcher } from '@/components/components/camp';
import { WorkFrame } from '@/components/views/camp';
import { TaskTopBar } from '@/components/components/kanban/topbar';
import { WorkArea } from '@/components/views/kanban';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import {
  checkInAccessOf,
  instructorViewOf,
  withMemberOptions,
} from '@buxa/server/composers/shared/members/withMemberOptions';
import { ROUTES } from '@/config/routes';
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
  // A teaching-view person without projects.read cannot load the boards. They go to My classes, the page for their own classes,
  // instead of a board load that would fail. Project access also decides whether the sidebar shows the Work items.
  const actor = camp ? await withMemberOptions(toActor(session, camp)) : null;
  const projectAccess = actor !== null && authorize(actor, 'tasks:read', { orgId: actor.orgId }).allow;
  // The Students item needs check-in (the instructor.check_in_out option), read the same way as the server reads it.
  const checkInAccess = checkInAccessOf(actor);
  if (camp && !projectAccess) {
    redirect(ROUTES.myClasses);
  }
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const archivedCamps = await listArchivedCamps();
  // An archived camp opens read-only: the store and the services refuse every write, and the page shows the banner.
  const archived = camp?.archived ?? false;
  const teaching = await instructorViewOf(camp ? toActor(session, camp) : null);
  const notifications = await loadNotifications();

  return (
    // Keyed by camp: a camp switch keeps this layout mounted, so without a new key the board store would keep the old camp's boards.
    <WorkArea key={camp?.orgId ?? 'no-camp'} user={user} campRole={camp?.role ?? null} archived={archived}>
      <WorkFrame
        role={camp?.role ?? null}
        teaching={teaching}
        projectAccess={projectAccess}
        checkInAccess={checkInAccess}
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
