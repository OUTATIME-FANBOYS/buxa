import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid, parseRosterScope } from '@buxa/domain';
import { RosterPage } from '@/components/views/groups';

export const metadata: Metadata = { title: 'Roster' };

/**
 * A session's printable roster, or one group's or room's (`?group=` or `?room=`). It lives in the (print) group, outside (app)/camp,
 * so the camp's sidebar and topbar are not drawn: the page is plain, with print styles. The id is checked first: anything that is not
 * a UUID is simply not found.
 */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ group?: string; room?: string }>;
}) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) {
    notFound();
  }
  const scope = parseRosterScope(await searchParams);

  return <RosterPage sessionId={sessionId} scope={scope} />;
}
