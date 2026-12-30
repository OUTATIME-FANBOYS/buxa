import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { campGateTarget } from '@buxa/domain';
import { AccessEnded, AccountMenu } from '@/components/components/camp';
import { CampSwitcher } from '@/components/components/camp';
import { WorkFrame } from '@/components/views/camp';
import { TaskTopBar } from '@/components/components/kanban/topbar';
import { WorkArea } from '@/components/views/kanban';
import { getCurrentCamp, requireSession, toActor } from '@buxa/server/shared/session/index';
import { withMemberOptions } from '@buxa/server/composers/members/withMemberOptions';
import { pathFor, selectedCampFacts } from '@buxa/server/composers/home/landingPath';
import { endedAccessMessage } from '@buxa/server/shared/auth/endedAccess';
import { navViewerOf } from '@buxa/shared';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { listArchivedCamps } from '@/actions/camp';
import { loadHomeSwitch } from '@buxa/server/composers/home/loadHomeSwitch';
import { assistantOn } from '@buxa/server/composers/assistant/assistantOn';
import { loadNotifications } from '@buxa/server/composers/notifications/loadNotifications';

/**
 * The shell for the work pages: home, tasks, projects, boards, calendar and reports.
 * It needs a session: the board acts as the signed-in person, and anyone else is sent to sign-in.
 * The task data is read from the database by the work area; the camp switcher and account menu come from the session.
 */
export default async function WorkLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const ended = await endedAccessMessage(session);
  if (ended !== null) {
    return <AccessEnded user={session.user} message={ended} />;
  }
  const camp = await getCurrentCamp(session);
  const actor = camp ? await withMemberOptions(toActor(session, camp)) : null;
  const navViewer = navViewerOf(actor, instructorPortalOn(), await assistantOn(actor));
  // The same gate the landing decision uses (libs/domain/src/homes/landing.ts): a selected camp without tasks:read goes to My classes,
  // instead of a board load that would fail.
  const gate = actor === null ? null : campGateTarget(selectedCampFacts(actor));
  if (gate !== null) {
    redirect(pathFor(gate));
  }
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const archivedCamps = await listArchivedCamps();
  // An archived camp opens read-only: the store and the services refuse every write, and the page shows the banner.
  const archived = camp?.archived ?? false;
  const notifications = await loadNotifications();
  const homeSwitch = await loadHomeSwitch(session);

  return (
    // Keyed by camp: a camp switch keeps this layout mounted, so without a new key the board store would keep the old camp's boards.
    <WorkArea key={camp?.orgId ?? 'no-camp'} user={user} campRole={camp?.role ?? null} archived={archived}>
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
