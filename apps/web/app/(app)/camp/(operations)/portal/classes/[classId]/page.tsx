import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { currentCampActor, loadPortalRoster } from '@buxa/server/composers/operations/portal/loadPortal';
import { PortalRoster } from '@/components/views/portal';

export const metadata: Metadata = { title: 'Roster' };

/** One class's roster (names and ages). Off unless BUXA_INSTRUCTOR_PORTAL=on; a class not assigned to the instructor is not found. */
export default async function Page({ params }: { params: Promise<{ classId: string }> }) {
  if (!instructorPortalOn()) {
    notFound();
  }
  const { classId } = await params;
  if (!isUuid(classId)) {
    notFound();
  }
  const actor = await currentCampActor();
  if (!actor) {
    notFound();
  }
  const loaded = await loadPortalRoster(actor, classId);
  if (!loaded.ok) {
    notFound();
  }

  return <PortalRoster className={loaded.value.className} rows={loaded.value.rows} />;
}
