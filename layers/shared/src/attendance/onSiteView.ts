import type { ClockFormat } from '@buxa/domain';
import type { PickupOption, OnSiteEntry } from './types';
import { displayName } from '../name';
import { formatCampTime } from '../time';

/**
 * An on-site entry as the screen reads it. `isMinor` may be null when the service cannot tell for this viewer: null is unknown, so the
 * screen neither marks the person as a child nor treats them as an adult. The server still decides every check-out.
 */
export type OnSiteEntryInput = Omit<OnSiteEntry, 'isMinor'> & { isMinor: boolean | null };

/** One row of the on-site list, already in words and camp-local time, ready for the client row. */
export interface OnSiteRowView {
  personId: string;
  name: string;
  /** The check-in time, with the day in front when it was before today. */
  arrivedAt: string;
  /** The session and class, or null for a camp-day visit. */
  place: string | null;
  isMinor: boolean | null;
  pickupOptions: PickupOption[];
}

const shortDay = (instant: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(instant),
  );

export function toOnSiteRow(row: OnSiteEntryInput, timeZone: string, clockFormat: ClockFormat): OnSiteRowView {
  const time = formatCampTime(row.entry.checkedInAt, timeZone, clockFormat);
  const place = [row.entry.sessionName, row.entry.className].filter(Boolean).join(' · ');

  return {
    personId: row.person.id,
    name: displayName(row.person),
    arrivedAt: row.earlierDay ? `${shortDay(row.entry.checkedInAt, timeZone)}, ${time}` : time,
    place: place || null,
    isMinor: row.isMinor,
    pickupOptions: row.pickupOptions,
  };
}

/** "3 people on site" and "1 person on site". */
export const onSiteSummary = (count: number): string => `${count} ${count === 1 ? 'person' : 'people'} on site now`;
