import type { Actor, RuleViolation } from '@buxa/domain';
import type { Booking, BookingInput, BookingQuery, Resource, ResourceInput, Rule, RuleRecord } from '@buxa/contracts';

export type { Booking, Resource, Rule, RuleRecord } from '@buxa/contracts';

/** The booking as the service has validated it, with the id the service assigned. */
export interface NewBooking extends BookingInput {
  id: string;
}

/**
 * What the rule decision sees, gathered inside the transaction. `poolBookings` are the pool's bookings that overlap the new one
 * (for the capacity check), and `personBookings` are every booking of the person named on the new one (for working hours and rest).
 */
export interface BookingFacts {
  pool: Resource;
  poolBookings: Booking[];
  personBookings: Booking[];
}

/** `allow` writes the booking. `overrodeRules` is true when rules were broken and the booking went ahead with a reason. */
export type BookingDecision =
  { kind: 'allow'; overrodeRules: boolean } | { kind: 'refuse'; violations: RuleViolation[] };

/** The decision callback. It runs inside the transaction, after the pool lock, and must be pure. */
export type BookingDecider = (facts: BookingFacts) => BookingDecision;

/**
 * Storage for pools (inventory), bookings, and camp rules. Callers decide whether something may happen (permissions); this layer
 * decides whether a booking fits. Implementations persist the change and write its audit entry in the same transaction. Every
 * method is scoped to the actor's organisation. Refusals and missing rows are thrown as the errors in ./errors.ts after the
 * transaction is rolled back, so nothing is written for a refused booking.
 */
export interface SchedulingRepository {
  listPools(userId: string, orgId: string): Promise<Resource[]>;
  /** Audits `pool.create`. */
  createPool(actor: Actor, input: ResourceInput): Promise<Resource>;
  /** Audits `pool.update`. Throws PoolNotFoundError. */
  updatePool(actor: Actor, poolId: string, input: ResourceInput): Promise<Resource>;
  listRules(userId: string, orgId: string): Promise<RuleRecord[]>;
  /** Inserts a rule when `ruleId` is null, otherwise changes that rule. Audits `rule.create` or `rule.update`. Throws RuleNotFoundError. */
  upsertRule(actor: Actor, ruleId: string | null, rule: Rule): Promise<RuleRecord>;
  /** Audits `rule.delete`. Throws RuleNotFoundError. */
  deleteRule(actor: Actor, ruleId: string): Promise<void>;
  /** The bookings that overlap the range (start inclusive, end exclusive), of one pool or of every pool. */
  listBookings(userId: string, orgId: string, query: BookingQuery): Promise<Booking[]>;
  /**
   * The only place that checks and books. In one transaction: locks the pool row (SELECT ... FOR UPDATE), then the person named on
   * the booking (if any), gathers the facts, and checks capacity with the new booking added. Over capacity throws
   * BookingConflictError and writes nothing. Otherwise runs `decide`; a refusal throws BookingRefusedError and writes nothing.
   * Otherwise inserts the booking and audits `booking.create`. Throws PoolNotFoundError, PersonNotFoundError.
   */
  createBookingChecked(actor: Actor, booking: NewBooking, decide: BookingDecider): Promise<Booking>;
}
