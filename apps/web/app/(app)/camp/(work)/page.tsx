import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { NewCampForm } from '@/components/components/camp';
import { HomePage } from '@/components/views/kanban';
import { loadHomeData } from '@/components/views/kanban';
import { getCurrentCamp, requireSession } from '@buxa/server/shared/session/index';
import { landingPath } from '@buxa/server/composers/shared/home/landingPath';
import { ROUTES } from '@/config/routes';

export const metadata: Metadata = { title: 'Home' };

/**
 * Home: the camp's dashboard. A person whose home is elsewhere (the family area) is sent there first, by the same resolver sign-in
 * uses. With no camp yet, first-run setup comes first.
 */
export default async function Page() {
  const session = await requireSession();
  const target = await landingPath(session);
  if (target !== ROUTES.camp) {
    redirect(target);
  }
  const camp = await getCurrentCamp(session);
  if (!camp) {
    return <NewCampForm first />;
  }

  const data = await loadHomeData(session);
  if (data === null) {
    return <NewCampForm first />;
  }

  return <HomePage data={data} />;
}
