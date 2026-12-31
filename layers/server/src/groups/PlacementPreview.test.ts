import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Actor, AgeRange, AssignmentDecision, AssignRole } from '@buxa/domain';
import { createGroupService, type GroupOutcome } from './GroupService';
import { InMemoryGroupRepository } from './InMemoryGroupRepository';

// The dry run and the real placement must agree: for the same state and the same inputs, the preview's decision is the one the
// placement reaches (allowed, or the same refusal), and the preview writes nothing. Both run on the in-memory store here; the
// Postgres adapter runs the same contract.

interface Options {
  capacity?: number;
  ratioCampers?: number | null;
  ageRange?: AgeRange | null;
  roomCapacity?: number;
}

async function setUp(options: Options = {}) {
  const repo = new InMemoryGroupRepository();
  const service = createGroupService({ repo });
  const orgId = randomUUID();
  const actor: Actor = { userId: randomUUID(), orgId, role: 'admin' };
  const session = repo.seedSession({ orgId, name: 'Summer 1', startsOn: '2027-07-05', endsOn: '2027-07-17' });
  const group = await repo.createGroup(actor, session.id, {
    name: 'Hawks',
    capacity: options.capacity ?? 4,
    ratioCampers: options.ratioCampers ?? null,
    ageRange: options.ageRange === undefined ? { minAge: 8, maxAge: 12 } : options.ageRange,
  });
  const room = await repo.createRoom(actor, session.id, {
    name: 'Lodge 1',
    location: 'North',
    capacity: options.roomCapacity ?? 6,
  });

  return {
    repo,
    service,
    actor,
    orgId,
    sessionId: session.id,
    groupId: group.id,
    roomId: room.id,
    person(dateOfBirth: string | null, roles: string[] = ['camper']): string {
      return repo.seedPerson({ orgId, dateOfBirth, roles }).id;
    },
  };
}

type Fixture = Awaited<ReturnType<typeof setUp>>;

function expectOk<T>(outcome: GroupOutcome<T>): T {
  if (!outcome.ok) {
    throw new Error(`expected success, got ${outcome.failure.reason}: ${outcome.failure.message}`);
  }

  return outcome.value;
}

/** Previews one placement, checks the preview wrote nothing, then places the same person with the same inputs. */
async function previewThenPlace(f: Fixture, personId: string, role: AssignRole = 'camper') {
  const auditBefore = f.repo.audit.length;
  const listBefore = await f.repo.listAssignments(f.actor.userId, f.orgId, f.sessionId);
  const preview = expectOk(
    await f.service.previewPlacements(f.actor, {
      sessionId: f.sessionId,
      groupId: f.groupId,
      roomId: f.roomId,
      placements: [{ personId, role }],
    }),
  );
  expect(f.repo.audit.length).toBe(auditBefore);
  expect(await f.repo.listAssignments(f.actor.userId, f.orgId, f.sessionId)).toEqual(listBefore);

  const real = await f.service.assign(f.actor, {
    sessionId: f.sessionId,
    personId,
    role,
    groupId: f.groupId,
    roomId: f.roomId,
  });

  return { decision: preview.items[0].decision, real };
}

/** The preview's decision and the placement's outcome agree: both allowed, or the same refusal reason. */
function expectSameOutcome(decision: AssignmentDecision, real: GroupOutcome<unknown>): void {
  if (decision.kind === 'allow') {
    expect(real.ok, 'the placement should be allowed').toBe(true);
  } else {
    expect(real.ok).toBe(false);
    expect(!real.ok && real.failure.reason).toBe(decision.reason);
  }
}

describe('the dry run agrees with the placement', () => {
  it('allows a camper whose age fits and whose place is free', async () => {
    const f = await setUp();
    const ada = f.person('2017-03-01');

    const { decision, real } = await previewThenPlace(f, ada);

    expect(decision).toEqual({ kind: 'allow', overrode: null });
    expectSameOutcome(decision, real);
  });

  it('refuses a group that is full (group_full)', async () => {
    const f = await setUp({ capacity: 1 });
    await previewThenPlace(f, f.person('2017-03-01'));
    const grace = f.person('2017-03-01');

    const { decision, real } = await previewThenPlace(f, grace);

    expect(decision.kind === 'refuse' && decision.reason).toBe('group_full');
    expectSameOutcome(decision, real);
  });

  it('refuses a camper below the group age range (age_out_of_range)', async () => {
    const f = await setUp();
    const rhea = f.person('2020-01-01');

    const { decision, real } = await previewThenPlace(f, rhea);

    expect(decision.kind === 'refuse' && decision.reason).toBe('age_out_of_range');
    expectSameOutcome(decision, real);
  });

  it('refuses a camper with no date of birth when the group has an age range (age_unknown)', async () => {
    const f = await setUp();
    const sam = f.person(null);

    const { decision, real } = await previewThenPlace(f, sam);

    expect(decision.kind === 'refuse' && decision.reason).toBe('age_unknown');
    expectSameOutcome(decision, real);
  });

  it('refuses a placement that breaks the staff ratio (ratio)', async () => {
    const f = await setUp({ ratioCampers: 1 });
    const instructor = f.person(null, ['instructor']);
    expectOk(
      await f.service.assign(f.actor, {
        sessionId: f.sessionId,
        personId: instructor,
        role: 'staff',
        groupId: f.groupId,
        roomId: f.roomId,
      }),
    );
    await previewThenPlace(f, f.person('2017-03-01'));

    const { decision, real } = await previewThenPlace(f, f.person('2017-03-01'));

    expect(decision.kind === 'refuse' && decision.reason).toBe('ratio');
    expectSameOutcome(decision, real);
  });

  it('refuses a room that another session uses on the same days (room_overlap)', async () => {
    const f = await setUp();
    const other = f.repo.seedSession({
      orgId: f.orgId,
      name: 'Summer 2',
      startsOn: '2027-07-10',
      endsOn: '2027-07-20',
    });
    const otherRoom = await f.repo.createRoom(f.actor, other.id, { name: 'Lodge 1', location: 'North', capacity: 6 });
    const otherGroup = await f.repo.createGroup(f.actor, other.id, {
      name: 'Owls',
      capacity: 4,
      ratioCampers: null,
      ageRange: null,
    });
    expectOk(
      await f.service.assign(f.actor, {
        sessionId: other.id,
        personId: f.person(null),
        role: 'camper',
        groupId: otherGroup.id,
        roomId: otherRoom.id,
      }),
    );

    const { decision, real } = await previewThenPlace(f, f.person('2017-03-01'));

    expect(decision.kind === 'refuse' && decision.reason).toBe('room_overlap');
    expectSameOutcome(decision, real);
  });

  it('refuses a room that is full (room_full)', async () => {
    const f = await setUp({ roomCapacity: 1 });
    await previewThenPlace(f, f.person('2017-03-01'));

    const { decision, real } = await previewThenPlace(f, f.person('2017-03-01'));

    expect(decision.kind === 'refuse' && decision.reason).toBe('room_full');
    expectSameOutcome(decision, real);
  });
});

describe('a batch is previewed in the order it is placed', () => {
  it('counts each allowed person for the ones after them, as the placements do', async () => {
    const f = await setUp({ capacity: 1 });
    const ada = f.person('2017-03-01');
    const grace = f.person('2017-03-01');

    const preview = expectOk(
      await f.service.previewPlacements(f.actor, {
        sessionId: f.sessionId,
        groupId: f.groupId,
        roomId: f.roomId,
        placements: [
          { personId: ada, role: 'camper' },
          { personId: grace, role: 'camper' },
        ],
      }),
    );
    const realAda = await f.service.assign(f.actor, {
      sessionId: f.sessionId,
      personId: ada,
      role: 'camper',
      groupId: f.groupId,
      roomId: f.roomId,
    });
    const realGrace = await f.service.assign(f.actor, {
      sessionId: f.sessionId,
      personId: grace,
      role: 'camper',
      groupId: f.groupId,
      roomId: f.roomId,
    });

    expect(preview.items.map(item => item.decision.kind)).toEqual(['allow', 'refuse']);
    expectSameOutcome(preview.items[0].decision, realAda);
    expectSameOutcome(preview.items[1].decision, realGrace);
  });

  it('tells an admin they may override a ratio refusal, and anyone else that they may not', async () => {
    const f = await setUp({ ratioCampers: 1 });
    const ada = f.person('2017-03-01');
    const grace = f.person('2017-03-01');
    const placements = [
      { personId: ada, role: 'camper' as const },
      { personId: grace, role: 'camper' as const },
    ];
    const input = { sessionId: f.sessionId, groupId: f.groupId, roomId: f.roomId, placements };

    expect(expectOk(await f.service.previewPlacements(f.actor, input)).canOverride).toBe(true);

    const staff: Actor = { userId: randomUUID(), orgId: f.orgId, role: 'staff' };
    expect(expectOk(await f.service.previewPlacements(staff, input)).canOverride).toBe(false);
  });

  it('refuses a viewer, as placing does', async () => {
    const f = await setUp();
    const viewer: Actor = { userId: randomUUID(), orgId: f.orgId, role: 'viewer' };

    await expect(
      f.service.previewPlacements(viewer, {
        sessionId: f.sessionId,
        groupId: f.groupId,
        roomId: f.roomId,
        placements: [{ personId: f.person('2017-03-01'), role: 'camper' }],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('groupsFittingAges', () => {
  it('lists the groups whose range fits every camper chosen, and any group for staff', async () => {
    const f = await setUp({ ageRange: { minAge: 8, maxAge: 12 } });
    await f.repo.createGroup(f.actor, f.sessionId, { name: 'Owls', capacity: 4, ratioCampers: null, ageRange: null });
    const bears = await f.repo.createGroup(f.actor, f.sessionId, {
      name: 'Bears',
      capacity: 4,
      ratioCampers: null,
      ageRange: { minAge: 13, maxAge: 15 },
    });
    const ten = f.person('2017-03-01');
    const fourteen = f.person('2013-03-01');

    const names = async (ids: string[]) => {
      const fitting = expectOk(await f.service.groupsFittingAges(f.actor, f.sessionId, ids));
      const all = await f.repo.listGroups(f.actor.userId, f.orgId, f.sessionId);

      return all
        .filter(g => fitting.includes(g.id))
        .map(g => g.name)
        .sort();
    };

    expect(await names([ten])).toEqual(['Hawks', 'Owls']);
    expect(await names([ten, fourteen])).toEqual(['Owls']);
    expect(await names([])).toEqual(['Bears', 'Hawks', 'Owls']);
    expect(bears.id).toBeTruthy();
  });

  it('answers for each camper on their own, reading the groups once however many there are', async () => {
    const f = await setUp({ ageRange: { minAge: 8, maxAge: 12 } });
    const ten = f.person('2017-03-01');
    const fourteen = f.person('2013-03-01');
    const reads = vi.spyOn(f.repo, 'listGroups');

    const fitting = expectOk(await f.service.groupsFittingEach(f.actor, f.sessionId, [ten, fourteen]));

    expect(fitting.get(ten)).toHaveLength(1);
    expect(fitting.get(fourteen)).toEqual([]);
    expect(reads).toHaveBeenCalledTimes(1);
  });
});
