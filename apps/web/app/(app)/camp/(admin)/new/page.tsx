import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { canCreateCamp } from '@buxa/domain';
import { ROUTES } from '@/config/routes';
import { NewCampForm } from '@/components/components/camp';
import { getCurrentCamp, requireSession } from '@buxa/server/shared/session/index';

export const metadata: Metadata = { title: 'New camp' };

/** Create a camp. With no camp yet this is the first-run setup; otherwise it adds another camp. */
export default async function Page() {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);
  if (!canCreateCamp({ camp }, session.memberships.length > 0)) {
    redirect(ROUTES.camp);
  }

  return <NewCampForm first={!camp} />;
}
