import type { CampRole, LocalDate } from '@buxa/domain';
import type { Actor } from '@buxa/domain';
import type { CheckInMethod } from '@buxa/contracts';
import type { LogRoleFilter } from '@buxa/domain';

/** One visit. Instants are ISO strings. User ids are resolved to names by the service, not here. */
export interface CheckInRecord {
  id: string;
  personId: string;
  checkedInAt: string;
  checkedInBy: string | null;
  method: CheckInMethod;
  checkedOutAt: string | null;
  checkedOutBy: string | null;
  collectedByPersonId: string | null;
  overrideReason: string | null;
  note: string | null;
  /** The session (a row of classes) the camper attends, or null for a camp-day visit. */
  sessionId: string | null;
  /** True when the camper had no active place in that session at check-in. */
  sessionUnassigned: boolean;
  /** The session's name, or null for a camp-day visit. */
  sessionName: string | null;
  /** The class (series) id the camper is enrolled in for the session, or null. */
  classId: string | null;
  /** The class (series) name, or null. */
  className: string | null;
}

export interface NewCheckIn {
  personId: string;
  at: string;
  method: CheckInMethod;
  overrideReason: string | null;
  note: string | null;
  sessionId: string | null;
  sessionUnassigned: boolean;
}
export interface NewCheckOut {
  personId: string;
  at: string;
  collectedByPersonId: string | null;
  overrideReason: string | null;
  note: string | null;
}
/** A correction of a closed visit's times. The service has already checked the times and the reason. */
export interface NewVisitCorrection {
  visitId: string;
  checkedInAt: string;
  checkedOutAt: string;
  reason: string;
}

/** What a correction found: the visit before and after, or why it could not be made. */
export type VisitCorrectionOutcome =
  { kind: 'corrected'; before: CheckInRecord; after: CheckInRecord } | { kind: 'not_found' } | { kind: 'still_open' };

/** `from` and `to` are instants (the service converts the camp's local days). `from` inclusive, `to` exclusive. Every other part is optional and they combine. */
export interface AttendanceQuery {
  from: string;
  to: string;
  personId?: string;
  onSiteOnly?: boolean;
  checkedOutOnly?: boolean;
  sessionId?: string;
  classId?: string;
  method?: CheckInMethod;
  checkedInBy?: string;
  /** Visits whose person holds one of the roles the choice counts. */
  role?: LogRoleFilter;
}

/** A camp that has at least one open visit of a camper: one member to act as (row-level security needs a member) and the camp's zone. */
export interface CamperCamp {
  orgId: string;
  userId: string;
  timezone: string;
}

/** An open visit of a camper, as the scheduled check-out reads it. Instants are ISO strings. */
export interface OpenCamperVisit {
  id: string;
  personId: string;
  checkedInAt: string;
}

/** One visit the scheduled check-out closes, at `checkedOutAt`. */
export interface AutoCheckOut {
  visitId: string;
  personId: string;
  checkedOutAt: string;
}

/** The choices the log's filter offers: sessions, classes (a series, under its session) and staff. */
export interface AttendanceFilterOptions {
  /** A session's own dates, as camp days (YYYY-MM-DD). */
  sessions: { id: string; name: string; startsOn: string | null; endsOn: string | null }[];
  classes: { id: string; name: string; sessionId: string }[];
}

export class AlreadyCheckedInError extends Error {
  readonly kind = 'already-checked-in';
  constructor() {
    super('Already checked in');
    this.name = 'AlreadyCheckedInError';
  }
}
export const isAlreadyCheckedIn = (e: unknown): e is AlreadyCheckedInError =>
  e instanceof Error && 'kind' in e && e.kind === 'already-checked-in';

export class NotOnSiteError extends Error {
  readonly kind = 'not-on-site';
  constructor() {
    super('Not on site');
    this.name = 'NotOnSiteError';
  }
}
export const isNotOnSite = (e: unknown): e is NotOnSiteError =>
  e instanceof Error && 'kind' in e && e.kind === 'not-on-site';

/** Most rows one query returns; a log longer than this is exported in date slices. */
export const MAX_LOG_ROWS = 5000;

/** One camp-local day's visitors, each person once. `minors` is how many of them are minors today. */
export interface DayVisitors {
  date: LocalDate;
  count: number;
  minors: number;
}

export interface VisitorWindow {
  /** Instants, both inclusive, as AttendanceQuery takes them. */
  from: string;
  to: string;
  timeZone: string;
  /** The camp's day, which decides who is a minor. */
  today: LocalDate;
}

/** The people on site now. */
export interface OnSiteCounts {
  total: number;
  minors: number;
  /** People on site holding any of the roles asked for. */
  staff: number;
}

export interface AttendanceRepository {
  /** Visitors per camp-local day, counted in one read with no row limit. Days with nobody are left out. */
  visitorsByDay(userId: string, orgId: string, window: VisitorWindow): Promise<DayVisitors[]>;
  onSiteCounts(userId: string, orgId: string, today: LocalDate, staffRoles: readonly CampRole[]): Promise<OnSiteCounts>;
  /** The person's open visit, or null. */
  openFor(userId: string, orgId: string, personId: string): Promise<CheckInRecord | null>;
  /** Everyone on site now, oldest arrival first. With `personIds`, only those people (an empty list gives none). */
  onSite(userId: string, orgId: string, personIds?: readonly string[]): Promise<CheckInRecord[]>;
  /** Audits `attendance.check_in`, and `attendance.override` as well when `overrideReason` is set. Throws AlreadyCheckedInError if a visit is open (the database refuses a second one even under a race), PersonNotFoundError. */
  checkIn(actor: Actor, input: NewCheckIn): Promise<CheckInRecord>;
  /** Closes the open visit. Audits `attendance.check_out` (and `attendance.override`). Throws NotOnSiteError. */
  checkOut(actor: Actor, input: NewCheckOut): Promise<CheckInRecord>;
  /**
   * Replaces the times of a closed visit in the camp, and audits `attendance.correct` (old and new times, and the reason) in the same
   * transaction. The visit stays closed, so it can never take the person's open-visit slot. Returns not_found for a visit of
   * another camp, and still_open for a visit that has no check-out.
   */
  correctVisit(actor: Actor, input: NewVisitCorrection): Promise<VisitCorrectionOutcome>;
  /** Newest first, at most MAX_LOG_ROWS. */
  log(userId: string, orgId: string, query: AttendanceQuery): Promise<CheckInRecord[]>;
  /** The sessions and classes the log's filter can name, for the camp. */
  filterOptions(userId: string, orgId: string): Promise<AttendanceFilterOptions>;
  /** The camps with an open visit of a camper. A camp with no member cannot be read under row-level security, so it is left out. */
  campsWithOpenCamperVisits(): Promise<CamperCamp[]>;
  /** The camp's open visits of campers, oldest first. */
  openCamperVisits(userId: string, orgId: string): Promise<OpenCamperVisit[]>;
  /**
   * Closes the given visits at their check-out instants, in one transaction with an `attendance.auto_check_out` audit entry per
   * visit (no user: the system). When any visit closed, the camp's owners and admins get one notification. A visit that is already
   * closed is skipped, so running it again closes nothing. Returns how many visits closed.
   */
  closeAutomatically(userId: string, orgId: string, closures: readonly AutoCheckOut[]): Promise<number>;
}
