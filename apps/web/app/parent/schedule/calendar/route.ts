import { getRuntime } from '@buxa/server/shared/runtime';
import { getOptionalSession } from '@buxa/server/shared/session/index';
import { childSchedule, guardedCamps, guardedChildren } from '@buxa/server/guardian/guardianPortal';
import { scheduleCalendar, type FeedSession } from '../../parentView';

/**
 * The guardian's sessions as a calendar file. The camp and child come from the query, and each is checked against the guardian's own
 * links before anything is read: a camp they are not linked to, or a child that is not theirs, is not found.
 */
export async function GET(request: Request): Promise<Response> {
  if (!getRuntime().config.parentPortal) {
    return new Response('Not found', { status: 404 });
  }
  const session = await getOptionalSession();
  if (!session) {
    return new Response('Sign in to download the schedule.', { status: 401 });
  }

  const pool = getRuntime().pool;
  const url = new URL(request.url);
  const camps = await guardedCamps(pool, session.user.id);
  const selected = camps.find(c => c.orgId === url.searchParams.get('camp'));
  if (!selected) {
    return new Response('Not found', { status: 404 });
  }

  const childParam = url.searchParams.get('child') ?? 'all';
  const children = await guardedChildren(pool, session.user.id, selected.orgId);
  const shown = childParam === 'all' ? children : children.filter(c => c.id === childParam);
  if (shown.length === 0) {
    return new Response('Not found', { status: 404 });
  }

  const items: FeedSession[] = (
    await Promise.all(
      shown.map(async child =>
        (await childSchedule(pool, session.user.id, selected.orgId, child.id)).map(s => ({ child, session: s })),
      ),
    )
  ).flat();

  return new Response(scheduleCalendar(items, selected.name, new Date()), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="camp-schedule.ics"',
      'Cache-Control': 'private, no-store',
    },
  });
}
