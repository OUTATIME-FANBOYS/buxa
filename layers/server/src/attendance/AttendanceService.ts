import type { OnSitePage, OnSiteQuery } from '@buxa/shared';
import type { LocalDate } from '@buxa/domain';
import type {
  AttendanceEntry,
  AttendanceField,
  AttendanceFilter,
  CheckInInput,
  CheckOutInput,
  CorrectVisitInput,
} from '@buxa/contracts';
import type { FieldDisplay } from '@buxa/shared/attendance/fields';
import type { Actor } from '@buxa/domain';
import type { AttendanceRepository } from './AttendanceRepository';
import type { ClassRepository } from '../classes/ClassRepository';
import type { GroupRepository } from '../groups/GroupRepository';
import type { InstructorScopeSource } from '../classes/instructorScope';
import type { MembershipRepository } from '../memberships/MembershipRepository';
import type { OrgRepository } from '../orgs/OrgRepository';
import type { PeopleRepository } from '../people/PeopleRepository';
import type { Clock } from '../shared/clock';

import type {
  CheckInResult,
  CheckOutResult,
  CorrectVisitResult,
  LogFilterChoices,
  OnSiteEntry,
  PickupOption,
} from '@buxa/shared/attendance/types';
import type { CheckInSessionOption } from '@buxa/shared/attendance/checkInSessions';
export type { CheckInResult, CheckInSessionOption, CheckOutResult, CorrectVisitResult, OnSiteEntry, PickupOption };
import type { CamperCheckOutSweep } from './autoCheckOut';
export type { CamperCheckOutSweep };

/** The people on site now. `minors` is null for a role that may not see the minor flag. */
export interface OnSiteTotals {
  total: number;
  staff: number;
  minors: number | null;
}

/** Days with visitors, oldest first. `complete` is false when a read hit its row limit, so older days may be short. */
export interface VisitorDays {
  days: { date: LocalDate; count: number; minors: number | null }[];
  complete: boolean;
}

/**
 * Check-in and check-out, applying decideCheckIn and decideCheckOut from @buxa/domain. "Today" is the camp's local day
 * (orgs.timezone). Names are resolved for display; staff appear by name. Check-in needs attendance:record, an override also
 * attendance:override; reading needs attendance:read (a volunteer reads only who is on site, with attendance:record); the export needs
 * attendance:export.
 */
export interface AttendanceService {
  /**
   * The sessions a check-in can name: those in progress today or starting today, in camp time. Needs attendance:record.
   * A camp with no such session has an empty list, and its check-ins stay camp-day visits.
   */
  checkInSessions(actor: Actor): Promise<CheckInSessionOption[]>;
  checkIn(actor: Actor, input: CheckInInput): Promise<CheckInResult>;
  checkOut(actor: Actor, input: CheckOutInput): Promise<CheckOutResult>;
  /**
   * Corrects the times of a closed visit, with a written reason, and audits `attendance.correct` with the old and new times. Needs
   * attendance:override (owner and admin); staff are refused with a 403. The rules are decideVisitCorrection in @buxa/domain.
   */
  correctVisit(actor: Actor, input: CorrectVisitInput): Promise<CorrectVisitResult>;
  /** What `onSite` would count, without loading the entries. */
  onSiteCounts(actor: Actor): Promise<OnSiteTotals>;
  /** Visitors per camp-local day from `from` to `to` inclusive, without loading the log. */
  visitorDays(actor: Actor, window: { from: LocalDate; to: LocalDate }): Promise<VisitorDays>;
  /** Everyone on site now, oldest arrival first. */
  onSite(actor: Actor): Promise<OnSiteEntry[]>;
  /** One page of `onSite`, narrowed and ordered by the query. */
  onSitePage(actor: Actor, query: OnSiteQuery): Promise<OnSitePage>;
  /** The log for camp-local days `from` to `to` inclusive, newest first. */
  log(actor: Actor, filter: AttendanceFilter): Promise<AttendanceEntry[]>;
  /** The choices the log's filter offers: sessions, classes (under their session) and staff. Needs attendance:read. */
  filterChoices(actor: Actor): Promise<LogFilterChoices>;
  /** One person's visits, newest first (for the person page). */
  history(actor: Actor, personId: string): Promise<AttendanceEntry[]>;
  /**
   * CSV text for the same filter: only the chosen columns, in table order, with the same display as the table (camp time, the
   * viewer's clock). Spreadsheet formulas are neutralised. Needs attendance:read and attendance:export.
   */
  exportCsv(actor: Actor, request: AttendanceExportRequest): Promise<string>;
  /**
   * The scheduled check-out, for every camp (no actor: the cron route runs it after checking CRON_SECRET). Closes each open camper
   * visit whose camp-local 23:00 has passed by `now`, audits `attendance.auto_check_out`, and notifies the camp's owners and admins
   * once per camp that closed any. Staff visits stay open.
   */
  closeCamperVisitsEverywhere(now: Date): Promise<CamperCheckOutSweep>;
}

/** What the CSV holds: the filter's rows, the columns chosen, and how times are shown. */
interface AttendanceExportRequest {
  filter: AttendanceFilter;
  fields: readonly AttendanceField[];
  display: FieldDisplay;
}

export interface AttendanceServiceDeps {
  attendance: AttendanceRepository;
  /** Teachers see and record only their classes' campers; this supplies that scope (see classes/instructorScope.ts). */
  classes: AttendanceClassSource;
  /** Active assignments (who is placed in a group and room for a session). A check-in is flagged when the camper has none. */
  groups: Pick<GroupRepository, 'listAssignments'>;
  people: PeopleRepository;
  memberships: MembershipRepository;
  orgs: OrgRepository;
  clock: Clock;
}

/** The class storage check-in reads: the teacher scope and the camp's sessions. */
type AttendanceClassSource = InstructorScopeSource & Pick<ClassRepository, 'listSessions'>;
