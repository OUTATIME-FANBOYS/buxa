import type { Actor, RuleViolation } from '@buxa/domain';
import type { Booking, ConflictReport, Resource, RuleRecord } from '@buxa/contracts';

/** A failure a screen can show: a stable reason, the copy to show, and the detail that explains it. */
export interface SchedulingFailure {
  reason: 'over-capacity' | 'rule-violation' | 'pool-not-found' | 'person-not-found';
  message: string;
  /** The spans where the pool would need more units than it holds, for an over-capacity refusal. */
  conflicts?: ConflictReport[];
  /** The camp rules the booking breaks, for a rule refusal (only when no reason was given). */
  violations?: RuleViolation[];
}

export type SchedulingOutcome<T> = { ok: true; value: T } | { ok: false; failure: SchedulingFailure };

/** Two bookings of one person that overlap. `bookingIds` are every booking active in the span, sorted. */
export interface StaffConflict {
  personId: string;
  startsAt: string;
  endsAt: string;
  bookingIds: string[];
}

export interface ConflictReportResult {
  /** Pools that need more units than they hold, in time order per pool. */
  pools: ConflictReport[];
  /** Staff members with overlapping bookings. */
  staff: StaffConflict[];
}

/**
 * What a screen or an API route may ask of pools, rules and bookings. Each method checks its permission first (a denial throws a
 * 403). Reads of pools, rules, bookings and the conflict report need scheduling:read; booking needs scheduling:book; pools and
 * rules are changed with scheduling:manage. Inputs are validated with the contract schemas and a bad one throws a 400.
 */
export interface SchedulingService {
  listPools(actor: Actor): Promise<Resource[]>;
  createPool(actor: Actor, input: unknown): Promise<Resource>;
  updatePool(actor: Actor, poolId: string, input: unknown): Promise<Resource>;
  listRules(actor: Actor): Promise<RuleRecord[]>;
  /** Creates a rule when `ruleId` is null, otherwise changes that rule. */
  upsertRule(actor: Actor, ruleId: string | null, input: unknown): Promise<RuleRecord>;
  deleteRule(actor: Actor, ruleId: string): Promise<void>;
  listBookings(actor: Actor, query: unknown): Promise<Booking[]>;
  /** Books units of a pool. Refused with `over-capacity`, or with `rule-violation` when a rule breaks and no reason was given. */
  createBooking(actor: Actor, input: unknown): Promise<SchedulingOutcome<Booking>>;
  conflictReport(actor: Actor, range: unknown): Promise<ConflictReportResult>;
}
