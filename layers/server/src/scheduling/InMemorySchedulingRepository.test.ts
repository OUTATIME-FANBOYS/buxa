import { describe, expect, it } from 'vitest';
import { schedulingRepositoryContract, type SchedulingFixture } from './schedulingRepository.contract';
import { inMemoryScheduling } from './inMemoryScheduling';

// The same contract the Postgres adapter runs (PgSchedulingRepository.pg.test.ts), so the in-memory store cannot drift from it.
schedulingRepositoryContract(() => {
  const setup = inMemoryScheduling();
  const fixture: SchedulingFixture = {
    service: setup.service,
    owner: setup.owner,
    otherOwner: setup.otherOwner,
    person: () => Promise.resolve(setup.person()),
    close: () => Promise.resolve(),
  };

  return Promise.resolve(fixture);
});

describe('InMemorySchedulingRepository audit', () => {
  it('writes an entry for each change, in order', async () => {
    const { repo, service, owner } = inMemoryScheduling();
    const canoes = await service.createPool(owner, { name: 'Canoes', units: 2 });
    await service.upsertRule(owner, null, { kind: 'rest-period', minHours: 1 });
    await service.createBooking(owner, {
      poolId: canoes.id,
      quantity: 1,
      startsAt: '2027-07-05T09:00:00+10:00',
      endsAt: '2027-07-05T10:00:00+10:00',
    });

    expect(repo.audit.map(entry => entry.action)).toEqual(['pool.create', 'rule.create', 'booking.create']);
  });
});
