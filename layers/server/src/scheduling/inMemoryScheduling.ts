import { randomUUID } from 'node:crypto';
import type { Actor, Role } from '@buxa/domain';
import type { Org } from '@buxa/contracts';
import { createSchedulingService } from './createSchedulingService';
import { InMemorySchedulingRepository } from './InMemorySchedulingRepository';

/** A camp in Sydney time, the zone every scheduling test uses. */
export function campOrg(orgId: string): Org {
  return {
    id: orgId,
    name: 'Test camp',
    slug: 'test-camp',
    createdAt: '2027-01-01T00:00:00.000Z',
    memberCount: 1,
    timezone: 'Australia/Sydney',
    holdMinutes: null,
  };
}

/** A fresh in-memory service with two camps, each with an owner. */
export function inMemoryScheduling(role: Role = 'owner') {
  const repo = new InMemorySchedulingRepository();
  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  const service = createSchedulingService({
    repo,
    orgs: { get: () => Promise.resolve(campOrg(orgId)) },
  });
  const actor = (forOrg: string, actorRole: Role): Actor => ({ userId: randomUUID(), orgId: forOrg, role: actorRole });

  return {
    repo,
    service,
    orgId,
    owner: actor(orgId, role),
    otherOwner: actor(otherOrgId, 'owner'),
    actor,
    person: () => repo.seedPerson(orgId),
  };
}
