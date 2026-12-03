import { describe, expect, it } from 'vitest';
import type { Role } from '@buxa/domain';
import { inMemoryScheduling } from './inMemoryScheduling';

// What the service does for a screen: each role is allowed what the matrix gives it, the contract schemas refuse a bad input, and
// the rules and the conflict report run. These use the in-memory store; Postgres runs the same contract.

const DAY = '2027-07-05';
const at = (time: string) => `${DAY}T${time}+10:00`;
const range = { from: at('00:00:00'), to: '2027-07-06T00:00:00+10:00' };

describe('SchedulingService permissions', () => {
  it.each<[Role, 'read' | 'book' | 'manage', boolean]>([
    ['owner', 'read', true],
    ['owner', 'book', true],
    ['owner', 'manage', true],
    ['admin', 'read', true],
    ['admin', 'book', true],
    ['admin', 'manage', true],
    ['staff', 'read', true],
    ['staff', 'book', true],
    ['staff', 'manage', false],
    ['viewer', 'read', false],
    ['viewer', 'book', false],
    ['viewer', 'manage', false],
  ])('%s may %s: %s', async (role, need, allowed) => {
    const { service, owner, actor } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 2 });
    const who = actor(owner.orgId, role);
    const attempt = async () => {
      if (need === 'read') return service.listPools(who);
      if (need === 'book')
        return service.createBooking(who, {
          poolId: canoes.id,
          quantity: 1,
          startsAt: at('09:00:00'),
          endsAt: at('10:00:00'),
        });

      return service.createPool(who, { name: 'Kayaks', units: 1 });
    };

    if (allowed) {
      await expect(attempt()).resolves.toBeDefined();
    } else {
      await expect(attempt()).rejects.toMatchObject({ statusCode: 403 });
    }
  });
});

describe('SchedulingService validation', () => {
  it('refuses a pool with no units, and a booking that ends before it starts, as a 400', async () => {
    const { service, owner } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 2 });

    await expect(service.createPool(owner, { name: 'Canoes', units: 0 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createBooking(owner, {
        poolId: canoes.id,
        quantity: 1,
        startsAt: at('10:00:00'),
        endsAt: at('09:00:00'),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('SchedulingService rules', () => {
  it('counts working hours per camp day in the camp zone, so a booking across midnight is split', async () => {
    const { service, owner, person } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 5 });
    const who = person();
    await service.upsertRule(owner, null, { kind: 'working-hours', maxHours: 3 });

    // 22:00 to 02:00 is 2 hours on each side of midnight in Sydney, so it is within a 3-hour day.
    const outcome = await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      personId: who,
      startsAt: at('22:00:00'),
      endsAt: '2027-07-06T02:00:00+10:00',
    });

    expect(outcome.ok).toBe(true);
  });

  it('refuses a rest-period breach and names the two bookings', async () => {
    const { service, owner, person } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 5 });
    const who = person();
    await service.upsertRule(owner, null, { kind: 'rest-period', minHours: 2 });
    const first = await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      personId: who,
      startsAt: at('09:00:00'),
      endsAt: at('10:00:00'),
    });
    if (!first.ok) throw new Error('first booking should be saved');

    const second = await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      personId: who,
      startsAt: at('10:30:00'),
      endsAt: at('11:30:00'),
    });

    expect(second.ok).toBe(false);
    if (second.ok) throw new Error('unreachable');
    expect(second.failure.reason).toBe('rule-violation');
    expect(second.failure.violations?.[0]?.bookingIds).toEqual([first.value.id, expect.any(String)]);
  });

  it('refuses a booking outside the opening windows of its resource', async () => {
    const { service, owner } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 2 });
    await service.upsertRule(owner, null, {
      kind: 'opening-hours',
      subjectId: canoes.id,
      windows: [{ start: Date.parse(at('08:00:00')), end: Date.parse(at('17:00:00')) }],
    });

    const outcome = await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      startsAt: at('07:00:00'),
      endsAt: at('08:00:00'),
    });

    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error('unreachable');
    expect(outcome.failure.violations?.[0]?.kind).toBe('opening-hours');
  });
});

describe('SchedulingService conflict report', () => {
  it('lists staff members with overlapping bookings', async () => {
    const { service, owner, person } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 5 });
    const kayaks = await service.createPool(owner, { name: 'Kayaks', units: 5 });
    const who = person();
    const a = await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      personId: who,
      startsAt: at('09:00:00'),
      endsAt: at('11:00:00'),
    });
    const b = await service.createBooking(owner, {
      poolId: kayaks.id,
      quantity: 1,
      personId: who,
      startsAt: at('10:00:00'),
      endsAt: at('12:00:00'),
    });
    if (!a.ok || !b.ok) throw new Error('both bookings should be saved');

    const report = await service.conflictReport(owner, range);

    expect(report.staff).toEqual([
      {
        personId: who,
        startsAt: new Date(at('10:00:00')).toISOString(),
        endsAt: new Date(at('11:00:00')).toISOString(),
        bookingIds: [a.value.id, b.value.id].sort(),
      },
    ]);
  });

  it('refuses a range that ends before it starts', async () => {
    const { service, owner } = inMemoryScheduling();

    await expect(service.conflictReport(owner, { from: range.to, to: range.from })).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
