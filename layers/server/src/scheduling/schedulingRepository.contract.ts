import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import type { Actor } from '@buxa/domain';
import type { Booking } from '@buxa/contracts';
import type { SchedulingOutcome, SchedulingService } from './SchedulingService';

/**
 * What a contract run needs from an adapter: the service wired to that adapter, an owner of camp A, an owner of camp B, a person in
 * camp A, and a way to close. The contract runs through the service so the rules and the storage are tested together.
 */
export interface SchedulingFixture {
  service: SchedulingService;
  owner: Actor;
  /** An owner of a second camp. Nothing in camp A may be seen or booked by this actor. */
  otherOwner: Actor;
  /** A person in camp A, for bookings that name one. */
  person(): Promise<string>;
  close(): Promise<void>;
}

const DAY = '2027-07-05';
/** Camp time is Australia/Sydney (+10:00 in July). */
const at = (time: string): string => `${DAY}T${time}+10:00`;

function expectOk<T>(outcome: SchedulingOutcome<T>): T {
  if (!outcome.ok) {
    throw new Error(`expected success, got ${outcome.failure.reason}: ${outcome.failure.message}`);
  }

  return outcome.value;
}

function expectFailure<T>(outcome: SchedulingOutcome<T>) {
  if (outcome.ok) {
    throw new Error('expected a refusal');
  }

  return outcome.failure;
}

/**
 * One contract for every SchedulingRepository adapter (through the service). The in-memory adapter and the Postgres adapter both run
 * these tests, so a rule that holds in one holds in the other.
 */
export function schedulingRepositoryContract(factory: () => Promise<SchedulingFixture>): void {
  describe('SchedulingRepository contract', () => {
    let fx: SchedulingFixture;
    beforeEach(async () => {
      fx = await factory();
    });
    afterEach(async () => {
      await fx.close();
    });

    const pool = (units: number, name = 'Canoes') => fx.service.createPool(fx.owner, { name, units });

    it('creates a pool and lists it with its units', async () => {
      const created = await fx.service.createPool(fx.owner, { name: 'Canoes', units: 12 });
      const listed = await fx.service.listPools(fx.owner);

      expect(listed).toEqual([expect.objectContaining({ id: created.id, name: 'Canoes', units: 12 })]);
    });

    it('books within the pool capacity', async () => {
      const canoes = await pool(2);
      const booked = expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 2,
          startsAt: at('09:00:00'),
          endsAt: at('11:00:00'),
        }),
      );

      expect(booked).toEqual(expect.objectContaining({ poolId: canoes.id, quantity: 2 }));
    });

    it('refuses a booking over capacity and writes nothing', async () => {
      const canoes = await pool(2);
      expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 2,
          startsAt: at('09:00:00'),
          endsAt: at('11:00:00'),
        }),
      );
      const failure = expectFailure(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('10:00:00'),
          endsAt: at('10:30:00'),
        }),
      );

      expect(failure.reason).toBe('over-capacity');
      expect(failure.conflicts).toHaveLength(1);
      const bookings = await fx.service.listBookings(fx.owner, {
        poolId: canoes.id,
        from: at('00:00:00'),
        to: at('23:59:00'),
      });
      expect(bookings).toHaveLength(1);
    });

    it('does not count touching bookings as a clash', async () => {
      const canoes = await pool(1);
      expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('08:00:00'),
          endsAt: at('10:00:00'),
        }),
      );

      expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('10:00:00'),
          endsAt: at('12:00:00'),
        }),
      );
    });

    it('lists the rules that were saved', async () => {
      const saved = await fx.service.upsertRule(fx.owner, null, { kind: 'working-hours', maxHours: 8 });

      expect(await fx.service.listRules(fx.owner)).toEqual([saved]);
    });

    it('refuses a rule breach without a reason and accepts it with one, storing the reason', async () => {
      const person = await fx.person();
      const canoes = await pool(5);
      await fx.service.upsertRule(fx.owner, null, { kind: 'working-hours', maxHours: 8 });

      const refused = expectFailure(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          personId: person,
          startsAt: at('00:00:00'),
          endsAt: at('09:00:00'),
        }),
      );
      expect(refused.reason).toBe('rule-violation');
      expect(refused.violations?.[0]?.kind).toBe('working-hours');

      const accepted: Booking = expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          personId: person,
          startsAt: at('00:00:00'),
          endsAt: at('09:00:00'),
          reason: 'Early start for the river trip',
        }),
      );
      expect(accepted.reason).toBe('Early start for the river trip');
    });

    it('reports the bookings that clash when a pool holds fewer units than its bookings need', async () => {
      const canoes = await pool(2);
      const first = expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('09:00:00'),
          endsAt: at('11:00:00'),
        }),
      );
      const second = expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('10:00:00'),
          endsAt: at('12:00:00'),
        }),
      );
      await fx.service.updatePool(fx.owner, canoes.id, { name: 'Canoes', units: 1 });

      const report = await fx.service.conflictReport(fx.owner, { from: at('00:00:00'), to: at('23:59:00') });

      expect(report.pools).toEqual([
        expect.objectContaining({
          poolId: canoes.id,
          bookingIds: [first.id, second.id].sort(),
          usage: 2,
          capacity: 1,
        }),
      ]);
    });

    it('shows another camp nothing, and cannot book its pool', async () => {
      const canoes = await pool(2);
      expectOk(
        await fx.service.createBooking(fx.owner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('09:00:00'),
          endsAt: at('10:00:00'),
        }),
      );

      expect(await fx.service.listPools(fx.otherOwner)).toEqual([]);
      expect(await fx.service.listRules(fx.otherOwner)).toEqual([]);
      expect(await fx.service.listBookings(fx.otherOwner, { from: at('00:00:00'), to: at('23:59:00') })).toEqual([]);
      const failure = expectFailure(
        await fx.service.createBooking(fx.otherOwner, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('09:00:00'),
          endsAt: at('10:00:00'),
        }),
      );
      expect(failure.reason).toBe('pool-not-found');
    });
  });
}
