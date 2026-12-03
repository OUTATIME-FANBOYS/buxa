import 'server-only';
import { cookies } from 'next/headers';
import type { ClockFormat, Actor } from '@buxa/domain';
import { VIEWER_TIME_ZONE_COOKIE, resolveViewerZone } from '@buxa/shared';
import { getRuntime } from '../../../shared/runtime';
import { findCampContext } from '../../admin/camp/campContext';
import { requireSession } from '../../../shared/session';

/** Who is asking, in the camp they are working in. Null when they have no camp selected (the caller answers not-found). */
export async function campActor(): Promise<Actor | null> {
  return (await findCampContext())?.actor ?? null;
}

/** The camp's IANA time zone. "Today" and every displayed time come from this, never from the server. */
export async function campZone(actor: Actor): Promise<string> {
  return (await getRuntime().services.orgs.getCamp(actor)).timezone;
}

/**
 * The zones and the clock (12 or 24 hour) for a screen that shows times.
 * - `timeZone` is the camp's zone. Use it for camp days (filters, the 23:00 rule) and for screens whose times are camp times.
 * - `viewerZone` is the zone a person reads a time in: their browser's zone from the cookie, or the camp's zone when the cookie is
 *   missing or not a zone. Use it for every check-in, check-out and "on site since" time.
 * The clock is always the signed-in person's own choice; when they have not chosen (null) it is 24 hour.
 */
export async function campClock(actor: Actor): Promise<{
  timeZone: string;
  viewerZone: string;
  clockFormat: ClockFormat;
}> {
  const [camp, session, jar] = await Promise.all([
    getRuntime().services.orgs.getCamp(actor),
    requireSession(),
    cookies(),
  ]);

  return {
    timeZone: camp.timezone,
    viewerZone: resolveViewerZone(jar.get(VIEWER_TIME_ZONE_COOKIE)?.value, camp.timezone),
    clockFormat: session.user.clockFormat ?? '24h',
  };
}
