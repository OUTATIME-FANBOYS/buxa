import { notFound } from 'next/navigation';
import { authorize, onSiteAction } from '@buxa/domain';
import { Empty } from '@/components/components';
import { PageHeader } from '@/components/components';
import { loadOnSitePage } from '@buxa/server/composers/index.server';
import { OnSiteList } from '@/components/components/attendance';
import { campActor, campClock } from '@buxa/server/composers/index.server';
import { onSiteSummary, parseOnSiteQuery, toOnSiteRow } from '@buxa/shared';

/** Everyone on site now, oldest arrival first, with check-out for staff. */
export async function OnSiteScreen({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const actor = await campActor();
  if (!actor) {
    notFound();
  }
  if (!authorize(actor, onSiteAction(actor)).allow) {
    return (
      <div className="page">
        <PageHeader title="On site" />
        <Empty icon="users" title="You cannot see who is on site" body="Ask a staff member." />
      </div>
    );
  }
  const query = parseOnSiteQuery(searchParams);
  const [{ entries, ...list }, { viewerZone, clockFormat }] = await Promise.all([
    loadOnSitePage(actor, query),
    campClock(actor),
  ]);
  const rows = entries.map(entry => toOnSiteRow(entry, viewerZone, clockFormat));
  const canRecord = authorize(actor, 'attendance:record').allow;
  const canOverride = authorize(actor, 'attendance:override').allow;

  if (list.total === 0) {
    return (
      <div className="page">
        <PageHeader title="On site" subtitle={onSiteSummary(0)} />
        <Empty icon="clock" title="No one is on site" body="People appear here when they are checked in." />
      </div>
    );
  }

  return (
    <div className="page">
      <OnSiteList
        title="On site"
        subtitle={onSiteSummary(list.total)}
        query={query}
        list={{ ...list, rows }}
        canRecord={canRecord}
        canOverride={canOverride}
      />
    </div>
  );
}
