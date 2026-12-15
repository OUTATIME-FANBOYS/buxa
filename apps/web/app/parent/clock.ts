import type { ClockFormat } from '@buxa/contracts';
import { formatCampDateTime } from '@buxa/shared';

/**
 * Times for the guardian's pages, in the CAMP's time zone, the same zone the camp's staff see. The browser's zone is not used: a
 * parent in another zone must read the same clock time as the camp. Pure, so the zone rule is tested without a session.
 */
export function guardianTimeFormatter(timeZone: string, clockFormat: ClockFormat): (instant: string) => string {
  return instant => formatCampDateTime(instant, timeZone, clockFormat);
}

/** The camp zone's short name at a moment, for example "PST" or "AEDT". Shown under a schedule so the reader knows the zone. */
export function campZoneLabel(timeZone: string, at: Date = new Date()): string {
  // en-US gives the common names (PST, EST); en-AU would call Los Angeles "GMT-8".
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(at)
    .find(p => p.type === 'timeZoneName');

  return part?.value ?? timeZone;
}
