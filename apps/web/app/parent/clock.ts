import 'server-only';
import { cookies } from 'next/headers';
import { formatCampDateTime, resolveViewerZone, VIEWER_TIME_ZONE_COOKIE } from '@buxa/shared';
import type { ClockFormat } from '@buxa/contracts';
import { requireSession } from '@buxa/server/shared/session/index';

/**
 * A formatter for the guardian's pages. A guardian has no camp membership, so the camp's time zone is not loaded here: times show in
 * the viewer's zone (the one the browser reported), and fall back to UTC until it has. The clock format is the person's own choice.
 */
export async function parentTimeFormatter(): Promise<(instant: string) => string> {
  const session = await requireSession();
  const jar = await cookies();
  const zone = resolveViewerZone(jar.get(VIEWER_TIME_ZONE_COOKIE)?.value, 'UTC');
  const clockFormat: ClockFormat = session.user.clockFormat ?? '24h';

  return instant => formatCampDateTime(instant, zone, clockFormat);
}
