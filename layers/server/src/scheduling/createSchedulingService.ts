import { randomUUID } from 'node:crypto';
import {
  BookingInputSchema,
  BookingQuerySchema,
  ResourceInputSchema,
  RuleSchema,
  ScheduleRangeSchema,
  type Booking,
  type Resource,
  type RuleRecord,
} from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import { badRequest, notFound } from '../shared/http/errors';
import { campZone } from '../shared/views';
import type { OrgRepository } from '../orgs/OrgRepository';
import type { Actor } from '@buxa/domain';
import { decideBooking } from './bookingDecision';
import { buildConflictReport, toConflictReport } from './conflictReport';
import { isBookingConflict, isBookingRefused, isPersonNotFound, isPoolNotFound, isRuleNotFound } from './errors';
import type { SchedulingOutcome, SchedulingService } from './SchedulingService';
import type { SchedulingRepository } from './SchedulingRepository';

export interface SchedulingServiceDeps {
  repo: SchedulingRepository;
  /** Read for the camp's time zone, which decides the camp days that the working-hours rule counts. */
  orgs: Pick<OrgRepository, 'get'>;
}

/** The subset of a zod schema that the service uses to validate input. */
interface Parser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
}

/** Parses input with a contract schema. A bad value is a 400 with the first message the schema gives. */
function parseOrBadRequest<T>(parser: Parser<T>, input: unknown): T {
  const result = parser.safeParse(input);
  if (!result.success) {
    throw badRequest(result.error.issues[0]?.message ?? 'Check the values and try again.');
  }

  return result.data;
}

/** Runs one booking write and turns the expected refusals into outcomes. Anything else is unexpected and is rethrown. */
async function attemptBooking(work: () => Promise<Booking>): Promise<SchedulingOutcome<Booking>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (isBookingConflict(error)) {
      return {
        ok: false,
        failure: {
          reason: 'over-capacity',
          message: 'The resource is fully booked for that time.',
          conflicts: error.conflicts.map(toConflictReport),
        },
      };
    }
    if (isBookingRefused(error)) {
      return {
        ok: false,
        failure: {
          reason: 'rule-violation',
          message: 'This booking breaks a camp rule. Give a reason to book it anyway.',
          violations: [...error.violations],
        },
      };
    }
    if (isPoolNotFound(error)) {
      return { ok: false, failure: { reason: 'pool-not-found', message: 'Resource not found' } };
    }
    if (isPersonNotFound(error)) {
      return { ok: false, failure: { reason: 'person-not-found', message: 'Person not found' } };
    }
    throw error;
  }
}

/** Maps a missing pool or rule to a 404; anything else is rethrown. */
async function notFoundOnMiss<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isPoolNotFound(error)) {
      throw notFound('Resource not found');
    }
    if (isRuleNotFound(error)) {
      throw notFound('Rule not found');
    }
    throw error;
  }
}

export function createSchedulingService({ repo, orgs }: SchedulingServiceDeps): SchedulingService {
  return {
    async listPools(actor: Actor): Promise<Resource[]> {
      assertAllowed(actor, 'scheduling:read');

      return repo.listPools(actor.userId, actor.orgId);
    },

    async createPool(actor, input) {
      assertAllowed(actor, 'scheduling:manage');
      const pool = parseOrBadRequest(ResourceInputSchema, input);

      return repo.createPool(actor, pool);
    },

    async updatePool(actor, poolId, input) {
      assertAllowed(actor, 'scheduling:manage');
      const pool = parseOrBadRequest(ResourceInputSchema, input);

      return notFoundOnMiss(() => repo.updatePool(actor, poolId, pool));
    },

    async listRules(actor): Promise<RuleRecord[]> {
      assertAllowed(actor, 'scheduling:read');

      return repo.listRules(actor.userId, actor.orgId);
    },

    async upsertRule(actor, ruleId, input) {
      assertAllowed(actor, 'scheduling:manage');
      const rule = parseOrBadRequest(RuleSchema, input);

      return notFoundOnMiss(() => repo.upsertRule(actor, ruleId, rule));
    },

    async deleteRule(actor, ruleId) {
      assertAllowed(actor, 'scheduling:manage');

      return notFoundOnMiss(() => repo.deleteRule(actor, ruleId));
    },

    async listBookings(actor, query) {
      assertAllowed(actor, 'scheduling:read');
      const parsed = parseOrBadRequest(BookingQuerySchema, query);

      return repo.listBookings(actor.userId, actor.orgId, parsed);
    },

    async createBooking(actor, input) {
      assertAllowed(actor, 'scheduling:book');
      const parsed = parseOrBadRequest(BookingInputSchema, input);
      const booking = { id: randomUUID(), ...parsed };
      const rules = (await repo.listRules(actor.userId, actor.orgId)).map(record => record.rule);
      const zone = await campZone(orgs, actor);

      return attemptBooking(() =>
        repo.createBookingChecked(actor, booking, facts => decideBooking(booking, facts, rules, zone)),
      );
    },

    async conflictReport(actor, range) {
      assertAllowed(actor, 'scheduling:read');
      const parsed = parseOrBadRequest(ScheduleRangeSchema, range);
      const [pools, bookings] = await Promise.all([
        repo.listPools(actor.userId, actor.orgId),
        repo.listBookings(actor.userId, actor.orgId, { from: parsed.from, to: parsed.to }),
      ]);

      return buildConflictReport(pools, bookings);
    },
  };
}
