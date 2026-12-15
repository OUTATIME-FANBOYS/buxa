import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InMemoryKanbanRepository } from './InMemoryKanbanRepository';
import { kanbanRepositoryContract } from './kanbanRepository.contract';

// The same contract the Postgres adapter runs (PgKanbanRepository.pg.test.ts), so the in-memory store cannot drift from it.
kanbanRepositoryContract(() => {
  const repo = new InMemoryKanbanRepository();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const actor = { userId: randomUUID(), orgId: orgA, role: 'owner' as const };
  const otherActor = { userId: randomUUID(), orgId: orgB, role: 'owner' as const };
  const memberId = randomUUID();
  const adminId = randomUUID();
  const viewerId = randomUUID();
  const secondOwnerId = randomUUID();
  const camperId = randomUUID();
  repo.nameCamper(camperId, 'Mia Park');
  repo.addMember(orgA, actor.userId);
  repo.addMember(orgA, secondOwnerId, 'owner', 'Second owner');
  repo.addMember(orgA, memberId, 'staff', 'Staff member');
  repo.addMember(orgA, adminId, 'admin', 'Camp admin');
  repo.addMember(orgA, viewerId, 'viewer', 'Viewer');
  repo.addMember(orgB, otherActor.userId);

  return Promise.resolve({
    repo,
    actor,
    otherActor,
    memberId,
    staff: { userId: memberId, orgId: orgA, role: 'staff' as const },
    admin: { userId: adminId, orgId: orgA, role: 'admin' as const },
    viewer: { userId: viewerId, orgId: orgA, role: 'viewer' as const },
    secondOwner: { userId: secondOwnerId, orgId: orgA, role: 'owner' as const },
    camperId,
    close: () => Promise.resolve(),
  });
});

describe('InMemoryKanbanRepository', () => {
  it('keeps each camp’s boards apart when both camps write', async () => {
    const repo = new InMemoryKanbanRepository();
    const orgA = randomUUID();
    const orgB = randomUUID();
    const a = { userId: randomUUID(), orgId: orgA, role: 'owner' as const };
    const b = { userId: randomUUID(), orgId: orgB, role: 'owner' as const };
    repo.addMember(orgA, a.userId);
    repo.addMember(orgB, b.userId);
    await repo.createBoard(a, { name: 'A board', description: '', deadline: null });

    expect(await repo.listBoards(b.userId, orgB)).toEqual([]);
    expect((await repo.listBoards(a.userId, orgA)).map(x => x.name)).toEqual(['A board']);
  });
});
