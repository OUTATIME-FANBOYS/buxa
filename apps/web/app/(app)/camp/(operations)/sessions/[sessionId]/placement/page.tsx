import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { PlacementPage } from '@/components/views/groups';

export const metadata: Metadata = { title: 'Placement' };

/** A session's placement board. The id is checked first: anything that is not a UUID is simply not found. */
export default async function Page({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) {
    notFound();
  }

  return <PlacementPage sessionId={sessionId} />;
}
