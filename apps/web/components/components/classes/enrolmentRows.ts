import type { Enrolment } from '@buxa/contracts';

/** The filter on an enrolments panel: everyone, or one kind of place. Held places come from the seat holds. */
export const ENROLMENT_FILTERS = ['all', 'enrolled', 'waitlisted', 'held'] as const;
export type EnrolmentFilter = (typeof ENROLMENT_FILTERS)[number];

export const ENROLMENT_FILTER_LABELS: Record<EnrolmentFilter, string> = {
  all: 'All',
  enrolled: 'Enrolled',
  waitlisted: 'Waitlisted',
  held: 'Held',
};

/** A hold on a place while a family completes its registration. Its household is the only name the hold carries. */
export interface HeldPlace {
  id: string;
  householdName: string;
  expiresAt: string;
}

/** One row of the panel: an enrolled camper, a camper on the waitlist, or a held place. */
export interface PanelRow {
  key: string;
  kind: 'enrolled' | 'waitlisted' | 'held';
  name: string;
  /** When the camper enrolled or joined the waitlist (held places have none). */
  since: string | null;
  /** The camper's place in the waitlist, from 1. */
  position: number | null;
  /** When a held place runs out. */
  expiresAt: string | null;
  /** The enrolment's id, for the withdraw action. Held places have none. */
  enrolmentId: string | null;
}

/**
 * The panel's rows in the order staff read them: enrolled campers by date, then the waitlist in the order people joined (position
 * 1 first), then held places by the time they run out. Cancelled enrolments are not listed.
 */
export function buildPanelRows(enrolments: readonly Enrolment[], holds: readonly HeldPlace[]): PanelRow[] {
  const byDate = (a: string, b: string) => a.localeCompare(b);
  const enrolled = enrolments
    .filter(e => e.status === 'enrolled')
    .sort((a, b) => byDate(a.enrolledAt, b.enrolledAt))
    .map<PanelRow>(e => ({
      key: `enrolled-${e.id}`,
      kind: 'enrolled',
      name: e.camperName,
      since: e.enrolledAt,
      position: null,
      expiresAt: null,
      enrolmentId: e.id,
    }));
  const waiting = enrolments
    .filter(e => e.status === 'waitlisted')
    .sort((a, b) => byDate(a.enrolledAt, b.enrolledAt))
    .map<PanelRow>((e, index) => ({
      key: `waitlisted-${e.id}`,
      kind: 'waitlisted',
      name: e.camperName,
      since: e.enrolledAt,
      position: index + 1,
      expiresAt: null,
      enrolmentId: e.id,
    }));
  const held = [...holds]
    .sort((a, b) => byDate(a.expiresAt, b.expiresAt))
    .map<PanelRow>(h => ({
      key: `held-${h.id}`,
      kind: 'held',
      name: h.householdName,
      since: null,
      position: null,
      expiresAt: h.expiresAt,
      enrolmentId: null,
    }));

  return [...enrolled, ...waiting, ...held];
}

/** Rows for one filter. `all` keeps every row. */
export function filterPanelRows(rows: readonly PanelRow[], filter: EnrolmentFilter): PanelRow[] {
  return filter === 'all' ? [...rows] : rows.filter(r => r.kind === filter);
}

/** The count beside each filter: everyone, then each kind of place. */
export function filterCounts(rows: readonly PanelRow[]): Record<EnrolmentFilter, number> {
  return {
    all: rows.length,
    enrolled: rows.filter(r => r.kind === 'enrolled').length,
    waitlisted: rows.filter(r => r.kind === 'waitlisted').length,
    held: rows.filter(r => r.kind === 'held').length,
  };
}

/**
 * The waitlist banner shows only when a place is free and someone is waiting: that is the one state where the promote action
 * does something. The camper it names is the first on the waitlist.
 */
export function waitlistBanner(freePlaces: number, rows: readonly PanelRow[]): { free: number; first: string } | null {
  const first = rows.find(r => r.kind === 'waitlisted');
  if (freePlaces <= 0 || !first) {
    return null;
  }

  return { free: freePlaces, first: first.name };
}

/** Parse the filter from the URL. Anything unknown is "all", so a stale or typed link still opens the panel. */
export function parseEnrolmentFilter(value: string | string[] | undefined): EnrolmentFilter {
  return typeof value === 'string' && (ENROLMENT_FILTERS as readonly string[]).includes(value)
    ? (value as EnrolmentFilter)
    : 'all';
}
