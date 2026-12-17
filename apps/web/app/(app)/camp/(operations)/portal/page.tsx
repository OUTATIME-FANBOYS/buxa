import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { currentCampActor, loadPortalSessions } from '@buxa/server/composers/operations/portal/loadPortal';
import { PortalSessions } from '@/components/views/portal';

export const metadata: Metadata = { title: 'My sessions' };

/** The instructor portal's sessions. Off unless BUXA_INSTRUCTOR_PORTAL=on; anyone who is not an instructor sees not found. */
export default async function Page() {
  if (!instructorPortalOn()) {
    notFound();
  }
  const actor = await currentCampActor();
  if (!actor) {
    notFound();
  }
  const loaded = await loadPortalSessions(actor);
  if (!loaded.ok) {
    notFound();
  }

  return <PortalSessions sessions={loaded.value} />;
}
