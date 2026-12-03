import type { Pool } from 'pg';
import { withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import type { Booking, BookingQuery, Resource, ResourceInput, Rule, RuleRecord } from '@buxa/contracts';
import type { Db } from '../people/pgRows';
import { BookingConflictError, BookingRefusedError } from './errors';
import { capacityConflictsFor, intervalOf } from './bookingDecision';
import {
  lockPerson,
  lockPool,
  selectBookingsInRange,
  selectPersonBookings,
  selectPoolBookingsOverlapping,
  selectPools,
  selectRules,
} from './PgSchedulingRows';
import {
  deleteRuleRow,
  insertBookingRow,
  insertPool,
  insertRule,
  updatePoolRow,
  updateRuleRow,
} from './PgSchedulingWrites';
import type { BookingFacts, BookingDecider, NewBooking, SchedulingRepository } from './SchedulingRepository';

/**
 * Postgres adapter for pools, bookings and camp rules. Every call runs in withOrg (row-level security), and every write audits in
 * the same transaction. The booking path is the one that matters: see createBookingChecked.
 */
export class PgSchedulingRepository implements SchedulingRepository {
  constructor(private readonly pool: Pool) {}

  listPools(userId: string, orgId: string): Promise<Resource[]> {
    return withOrg(this.pool, userId, orgId, db => selectPools(db));
  }

  createPool(actor: Actor, input: ResourceInput): Promise<Resource> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => insertPool(db, actor, input));
  }

  updatePool(actor: Actor, poolId: string, input: ResourceInput): Promise<Resource> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => updatePoolRow(db, actor, poolId, input));
  }

  listRules(userId: string, orgId: string): Promise<RuleRecord[]> {
    return withOrg(this.pool, userId, orgId, db => selectRules(db));
  }

  upsertRule(actor: Actor, ruleId: string | null, rule: Rule): Promise<RuleRecord> {
    return withOrg(this.pool, actor.userId, actor.orgId, db =>
      ruleId === null ? insertRule(db, actor, rule) : updateRuleRow(db, actor, ruleId, rule),
    );
  }

  deleteRule(actor: Actor, ruleId: string): Promise<void> {
    return withOrg(this.pool, actor.userId, actor.orgId, db => deleteRuleRow(db, actor, ruleId));
  }

  listBookings(userId: string, orgId: string, query: BookingQuery): Promise<Booking[]> {
    return withOrg(this.pool, userId, orgId, db =>
      selectBookingsInRange(db, { from: query.from, to: query.to, poolId: query.poolId }),
    );
  }

  /**
   * The checked booking, in one transaction. Lock order is fixed: the pool row first, then the person row (when a person is named).
   * Under those locks the overlapping bookings are read, the capacity is checked with the new booking added, and the rule decision
   * runs. Only then is the row inserted. A refusal throws after the transaction is rolled back, so nothing is written for it.
   */
  createBookingChecked(actor: Actor, booking: NewBooking, decide: BookingDecider): Promise<Booking> {
    return withOrg(this.pool, actor.userId, actor.orgId, async db => {
      const pool = await lockPool(db, booking.poolId);
      if (booking.personId !== undefined) {
        await lockPerson(db, booking.personId);
      }

      const facts = await gatherFacts(db, pool, booking);
      const conflicts = capacityConflictsFor(pool, facts.poolBookings, booking);
      if (conflicts.length > 0) {
        throw new BookingConflictError(conflicts);
      }

      const decision = decide(facts);
      if (decision.kind === 'refuse') {
        throw new BookingRefusedError(decision.violations);
      }

      return insertBookingRow(db, actor, booking);
    });
  }
}

/** What the decision needs, read under the locks. The person's bookings are empty when no person is named. */
async function gatherFacts(db: Db, pool: Resource, booking: NewBooking): Promise<BookingFacts> {
  const interval = intervalOf(booking);
  const poolBookings = await selectPoolBookingsOverlapping(
    db,
    pool.id,
    new Date(interval.start).toISOString(),
    new Date(interval.end).toISOString(),
  );
  if (booking.personId === undefined) {
    return { pool, poolBookings, personBookings: [] };
  }
  const personBookings = await selectPersonBookings(db, booking.personId);

  return { pool, poolBookings, personBookings };
}
