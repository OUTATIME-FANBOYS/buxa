import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { NewCampForm } from '@/components/components/camp';
import { HomePage } from '@/components/views/kanban';
import { loadHomeCamp } from '@/components/views/kanban';
import { ROUTES } from '@/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { getCurrentCamp, requireSession } from '@buxa/server/shared/session/index';
import { guardedCamps } from '@buxa/server/guardian/guardianPortal';

export const metadata: Metadata = { title: 'Home' };

/**
 * Home: the camp's dashboard. With no camp yet: a guardian (a login with a guardian link) goes to their family area, and anyone else
 * sees first-run setup. A person with a camp always lands here.
 */
export default async function Page() {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  if (!camp) {
    if ((await guardedCamps(getRuntime().pool, session.user.id)).length > 0) {
      redirect(ROUTES.parent);
    }

    return <NewCampForm first />;
  }

  return <HomePage camp={await loadHomeCamp()} />;
}
