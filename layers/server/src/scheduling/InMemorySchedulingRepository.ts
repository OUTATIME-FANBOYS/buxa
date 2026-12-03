import { randomUUID } from 'node:crypto';
import {
  RuleSchema,
  type Booking,
  type BookingQuery,
  type Resource,
  type ResourceInput,
  type Rule,
  type RuleRecord,
} from '@buxa/contracts';
import type { Actor, AuditAction } from '@buxa/domain';
import type { BookingFacts, NewBooking, SchedulingRepository, BookingDecider } from './SchedulingRepository';
import {
  BookingConflictError,
  BookingRefusedError,
  PersonNotFoundError,
  PoolNotFoundError,
  RuleNotFoundError,
} from './errors';
import { capacityConflictsFor, intervalOf } from './bookingDecision';

/** One audit entry as the in-memory store keeps it, for tests to read. */
export interface InMemorySchedulingAudit {
  orgId: string;
  action: AuditAction;
  entityId: string;
}

interface StoredBooking {
  orgId: string;
  booking: Booking;
}

/**
 * In-memory SchedulingRepository. Each method is synchronous inside, so the read, the check and the write of createBookingChecked
 * cannot interleave with another call; that is the in-memory counterpart of the pool lock in the Postgres adapter.
 */
export class InMemorySchedulingRepository implements SchedulingRepository {
  private readonly pools = new Map<string, { orgId: string; resource: Resource }>();
  private readonly bookings: StoredBooking[] = [];
  private readonly rules = new Map<string, { orgId: string; record: RuleRecord }>();
  private readonly people = new Map<string, string>();
  readonly audit: InMemorySchedulingAudit[] = [];

  /** Adds a person to a camp, for the bookings that name one. Returns the person's id. */
  seedPerson(orgId: string): string {
    const id = randomUUID();
    this.people.set(id, orgId);

    return id;
  }

  listPools(_userId: string, orgId: string): Promise<Resource[]> {
    return Promise.resolve([...this.pools.values()].filter(p => p.orgId === orgId).map(p => p.resource));
  }

  createPool(actor: Actor, input: ResourceInput): Promise<Resource> {
    const resource: Resource = { id: randomUUID(), ...input };
    this.pools.set(resource.id, { orgId: actor.orgId, resource });
    this.record(actor, 'pool.create', resource.id);

    return Promise.resolve(resource);
  }

  updatePool(actor: Actor, poolId: string, input: ResourceInput): Promise<Resource> {
    const stored = this.pools.get(poolId);
    if (!stored || stored.orgId !== actor.orgId) {
      return Promise.reject(new PoolNotFoundError());
    }
    const resource: Resource = { id: poolId, ...input };
    this.pools.set(poolId, { orgId: actor.orgId, resource });
    this.record(actor, 'pool.update', poolId);

    return Promise.resolve(resource);
  }

  listRules(_userId: string, orgId: string): Promise<RuleRecord[]> {
    return Promise.resolve([...this.rules.values()].filter(r => r.orgId === orgId).map(r => r.record));
  }

  upsertRule(actor: Actor, ruleId: string | null, rule: Rule): Promise<RuleRecord> {
    const id = ruleId ?? randomUUID();
    if (ruleId !== null) {
      const stored = this.rules.get(ruleId);
      if (!stored || stored.orgId !== actor.orgId) {
        return Promise.reject(new RuleNotFoundError());
      }
    }
    const record: RuleRecord = { id, rule: RuleSchema.parse(rule) };
    this.rules.set(id, { orgId: actor.orgId, record });
    this.record(actor, ruleId === null ? 'rule.create' : 'rule.update', id);

    return Promise.resolve(record);
  }

  deleteRule(actor: Actor, ruleId: string): Promise<void> {
    const stored = this.rules.get(ruleId);
    if (!stored || stored.orgId !== actor.orgId) {
      return Promise.reject(new RuleNotFoundError());
    }
    this.rules.delete(ruleId);
    this.record(actor, 'rule.delete', ruleId);

    return Promise.resolve();
  }

  listBookings(_userId: string, orgId: string, query: BookingQuery): Promise<Booking[]> {
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);

    return Promise.resolve(
      this.bookings
        .filter(stored => stored.orgId === orgId)
        .map(stored => stored.booking)
        .filter(booking => query.poolId === undefined || booking.poolId === query.poolId)
        .filter(booking => Date.parse(booking.startsAt) < to && Date.parse(booking.endsAt) > from),
    );
  }

  createBookingChecked(actor: Actor, booking: NewBooking, decide: BookingDecider): Promise<Booking> {
    const pool = this.pools.get(booking.poolId);
    if (!pool || pool.orgId !== actor.orgId) {
      return Promise.reject(new PoolNotFoundError());
    }
    if (booking.personId !== undefined && this.people.get(booking.personId) !== actor.orgId) {
      return Promise.reject(new PersonNotFoundError());
    }

    const facts = this.factsFor(actor.orgId, pool.resource, booking);
    const conflicts = capacityConflictsFor(pool.resource, facts.poolBookings, booking);
    if (conflicts.length > 0) {
      return Promise.reject(new BookingConflictError(conflicts));
    }

    const decision = decide(facts);
    if (decision.kind === 'refuse') {
      return Promise.reject(new BookingRefusedError(decision.violations));
    }

    const saved: Booking = {
      id: booking.id,
      poolId: booking.poolId,
      quantity: booking.quantity,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      ...(booking.personId !== undefined ? { personId: booking.personId } : {}),
      ...(booking.reason !== undefined && booking.reason.length > 0 ? { reason: booking.reason } : {}),
    };
    this.bookings.push({ orgId: actor.orgId, booking: saved });
    this.record(actor, 'booking.create', saved.id);

    return Promise.resolve(saved);
  }

  /** The pool's bookings that overlap the new one, and every booking of the person named on it. */
  private factsFor(orgId: string, pool: Resource, booking: NewBooking): BookingFacts {
    const interval = intervalOf(booking);
    const inCamp = this.bookings.filter(stored => stored.orgId === orgId).map(stored => stored.booking);
    const poolBookings = inCamp.filter(
      existing =>
        existing.poolId === pool.id &&
        intervalOf(existing).start < interval.end &&
        intervalOf(existing).end > interval.start,
    );
    const personBookings =
      booking.personId === undefined ? [] : inCamp.filter(existing => existing.personId === booking.personId);

    return { pool, poolBookings, personBookings };
  }

  private record(actor: Actor, action: AuditAction, entityId: string): void {
    this.audit.push({ orgId: actor.orgId, action, entityId });
  }
}
