import type { AttendanceEntry, PersonSummary } from '@buxa/contracts';
import type { AccessStatus, VisitCorrectionRefusal } from '@buxa/domain';

/** Expected outcomes are results, not exceptions, so a screen can render each one. Unexpected problems still throw. */
export type CheckInResult =
  /** `unassigned`: the camper had no active place in the session they were checked in to. The check-in still stands. */
  | { ok: true; entry: AttendanceEntry; overridden: boolean; unassigned: boolean }
  | { ok: false; reason: 'already_on_site'; since: string }
  | { ok: false; reason: 'not_valid'; status: Exclude<AccessStatus, 'valid'>; canOverride: boolean }
  | { ok: false; reason: 'override_needs_reason' }
  | { ok: false; reason: 'archived' };

export type CheckOutResult =
  | { ok: true; entry: AttendanceEntry; overridden: boolean }
  | { ok: false; reason: 'not_on_site' }
  | { ok: false; reason: 'pickup_required'; canOverride: boolean; guardians: PickupOption[] }
  | { ok: false; reason: 'pickup_not_authorised'; canOverride: boolean; guardians: PickupOption[] }
  | { ok: false; reason: 'override_needs_reason' };

/** An admin's correction of a closed visit's times. The refusals are the domain's rules, plus a missing visit and an open one. */
export type CorrectVisitResult = { ok: true; entry: AttendanceEntry } | { ok: false; reason: CorrectVisitRefusal };

export type CorrectVisitRefusal = VisitCorrectionRefusal | 'not_found' | 'still_open';

/** Someone who may collect a child (a guardian with can_pickup in one of the child's households). */
export interface PickupOption {
  personId: string;
  name: string;
  relationship: string;
}

/**
 * `isMinor` is null when the actor may not see contact-level status (no people:read_contact, i.e. viewers). Pickup options are
 * only given when the child is known to be a minor, so they are empty for those viewers too.
 */
export interface OnSiteEntry {
  entry: AttendanceEntry;
  person: PersonSummary;
  isMinor: boolean | null;
  pickupOptions: PickupOption[];
  /** Checked in before today (the camp's day), so probably never checked out. */
  earlierDay: boolean;
}

/** How the On site list is narrowed and ordered. It lives in the page's address. */
export interface OnSiteQuery {
  name: string;
  who: 'all' | 'campers' | 'staff';
  /** A session or class id, or null for all of them. */
  place: string | null;
  order: 'oldest' | 'newest';
  earlierOnly: boolean;
  page: number;
}

/** One page of the people on site who match a query. */
export interface OnSitePage {
  entries: OnSiteEntry[];
  /** Everyone on site the actor may see, whatever the filters. */
  total: number;
  matching: number;
  page: number;
  pageCount: number;
  from: number;
  to: number;
  /** How many each "who" choice would show with the other filters as they are. */
  who: Record<OnSiteQuery['who'], number>;
  /** The sessions and classes of the people on site, by name. */
  places: { id: string; name: string }[];
  /** How many of everyone on site checked in before today. */
  earlierCount: number;
}

/** The outcome of reading a code. `unknown` is the single neutral answer for unreadable, unknown and revoked codes alike. */
export type ScanResult = { kind: 'unknown' } | { kind: 'person'; person: PersonSummary };

/** The log filter's choices: the camp's sessions, its classes (a series, under its session) and its staff. */
export interface LogFilterChoices {
  /** `startsOn` and `endsOn` are camp days; choosing the session fills the date range with them. */
  sessions: { id: string; name: string; startsOn?: string | null; endsOn?: string | null }[];
  classes: { id: string; name: string; sessionId: string }[];
  staff: { id: string; name: string }[];
}
