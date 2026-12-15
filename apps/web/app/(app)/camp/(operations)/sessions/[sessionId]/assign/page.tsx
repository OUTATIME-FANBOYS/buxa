import { notFound, permanentRedirect } from 'next/navigation';
import { isUuid } from '@buxa/domain';
import { placementPath } from '@buxa/shared/config/routes';

/** The old assign page. Placement now lives on the placement board, so old links are sent there permanently. */
export default async function Page({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) {
    notFound();
  }

  permanentRedirect(placementPath(sessionId));
}
