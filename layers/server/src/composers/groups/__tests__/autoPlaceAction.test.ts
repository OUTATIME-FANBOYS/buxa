import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settle, type Role } from '@buxa/domain';

// Auto-place end to end, without a database. Suggesting only reads and dry-runs: it never writes. Applying writes each kept row
// through the same assign service as the place dialog, so a row the server refuses is named and not placed.
const services = vi.hoisted(() => ({
  groups: { groupsFittingEach: vi.fn(), previewPlacements: vi.fn(), assign: vi.fn() },
  people: { list: vi.fn() },
}));
const session = vi.hoisted<{ role: Role | null }>(() => ({ role: 'staff' }));
const loaded = vi.hoisted(() => ({
  value: {
    groups: [] as unknown[],
    rooms: [] as unknown[],
  },
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@buxa/server/shared/runtime', () => ({ getRuntime: () => ({ services }) }));
vi.mock('@buxa/server/composers/common/camp', () => ({
  currentActor: () => settle(() => (session.role ? { userId: 'u1', orgId: 'o1', role: session.role } : null)),
}));
vi.mock('../loadGroupsPage', () => ({
  loadSessionGroups: () => Promise.resolve({ ok: true, value: loaded.value }),
}));

const { suggestAutoPlacementAction, applyAutoPlacementAction } = await import('../autoPlaceAction');

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const ADA = '22222222-2222-4222-8222-222222222222';
const GRACE = '33333333-3333-4333-8333-333333333333';
const SAM = '77777777-7777-4777-8777-777777777777';
const ALPHA = '44444444-4444-4444-8444-444444444444';
const BETA = '45454545-4545-4545-8545-454545454545';
const ROOM = '55555555-5555-4555-8555-555555555555';
const ROOM_TWO = '56565656-5656-4565-8565-565656565656';

const PEOPLE = [
  { id: ADA, givenName: 'Ada', familyName: 'Lovelace', roles: ['camper'] },
  { id: GRACE, givenName: 'Grace', familyName: 'Hopper', roles: ['camper'] },
  { id: SAM, givenName: 'Sam', familyName: 'Rivera', roles: ['instructor'] },
];

beforeEach(() => {
  vi.clearAllMocks();
  session.role = 'staff';
  services.people.list.mockResolvedValue(PEOPLE);
  loaded.value = {
    groups: [
      { id: ALPHA, name: 'Alpha', capacity: 10, campers: 2, lastRoomId: ROOM },
      { id: BETA, name: 'Beta', capacity: 10, campers: 5, lastRoomId: null },
    ],
    rooms: [
      { id: ROOM, name: 'Hall', capacity: 20, campers: 0 },
      { id: ROOM_TWO, name: 'Yard', capacity: 20, campers: 0 },
    ],
  };
  services.groups.groupsFittingEach.mockImplementation((_actor: unknown, _session: string, ids: string[]) =>
    Promise.resolve({ ok: true, value: new Map(ids.map(id => [id, [ALPHA, BETA]])) }),
  );
  services.groups.previewPlacements.mockImplementation(
    (_actor: unknown, input: { placements: { personId: string }[] }) =>
      Promise.resolve({
        ok: true,
        value: {
          items: input.placements.map(p => ({
            personId: p.personId,
            role: 'camper',
            decision: { kind: 'allow', overrode: null },
          })),
          canOverride: false,
        },
      }),
  );
});

describe('suggestAutoPlacementAction', () => {
  it('suggests the best fit group and its last room, checked by the server dry run, and writes nothing', async () => {
    const result = await suggestAutoPlacementAction(SESSION_ID, [ADA, GRACE]);

    expect(result).toEqual({
      ok: true,
      rows: [
        {
          personId: ADA,
          name: 'Ada Lovelace',
          groupId: ALPHA,
          groupName: 'Alpha',
          roomId: ROOM,
          roomName: 'Hall',
          ready: true,
          message: '',
          reason: null,
        },
        {
          personId: GRACE,
          name: 'Grace Hopper',
          groupId: ALPHA,
          groupName: 'Alpha',
          roomId: ROOM,
          roomName: 'Hall',
          ready: true,
          message: '',
          reason: null,
        },
      ],
    });
    expect(services.groups.assign).not.toHaveBeenCalled();
  });

  it('leaves staff out: only campers are auto-placed', async () => {
    const result = await suggestAutoPlacementAction(SESSION_ID, [SAM]);

    expect(result).toEqual({ ok: true, rows: [] });
    expect(services.groups.previewPlacements).not.toHaveBeenCalled();
  });

  it('marks a camper not ready, with the reason, when no group fits their age', async () => {
    services.groups.groupsFittingEach.mockResolvedValue({ ok: true, value: new Map() });

    const result = await suggestAutoPlacementAction(SESSION_ID, [ADA]);

    expect(result).toEqual({
      ok: true,
      rows: [
        {
          personId: ADA,
          name: 'Ada Lovelace',
          groupId: null,
          groupName: null,
          roomId: null,
          roomName: null,
          ready: false,
          message: 'No group fits their age with space left.',
          reason: 'no-group',
        },
      ],
    });
  });

  it('shows the server refusal as the row message when the dry run says no', async () => {
    services.groups.previewPlacements.mockResolvedValue({
      ok: true,
      value: {
        items: [
          {
            personId: ADA,
            role: 'camper',
            decision: { kind: 'refuse', reason: 'group_full', capacity: 10 },
          },
        ],
        canOverride: false,
      },
    });

    const result = await suggestAutoPlacementAction(SESSION_ID, [ADA]);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0]?.ready).toBe(false);
      expect(result.rows[0]?.message).not.toBe('');
    }
  });

  it('refuses without a signed-in camp', async () => {
    session.role = null;

    const result = await suggestAutoPlacementAction(SESSION_ID, [ADA]);
    expect(result.ok).toBe(false);
  });
});

describe('applyAutoPlacementAction', () => {
  it('places each kept row through the assign service and counts them', async () => {
    services.groups.assign.mockResolvedValue({ ok: true, value: {} });

    const result = await applyAutoPlacementAction(SESSION_ID, [
      { personId: ADA, groupId: ALPHA, roomId: ROOM },
      { personId: GRACE, groupId: ALPHA, roomId: ROOM },
    ]);

    expect(services.groups.assign).toHaveBeenCalledTimes(2);
    expect(services.groups.assign).toHaveBeenCalledWith(expect.anything(), {
      sessionId: SESSION_ID,
      personId: ADA,
      role: 'camper',
      groupId: ALPHA,
      roomId: ROOM,
    });
    expect(result).toEqual({ ok: true, message: '2 campers are placed.', placed: 2, refused: [] });
  });

  it('keeps going past a refused row and names it, so the placed rows stay placed', async () => {
    services.groups.assign
      .mockResolvedValueOnce({ ok: false, failure: { message: 'Ada is too old for this group.' } })
      .mockResolvedValueOnce({ ok: true, value: {} });

    const result = await applyAutoPlacementAction(SESSION_ID, [
      { personId: ADA, groupId: ALPHA, roomId: ROOM },
      { personId: GRACE, groupId: ALPHA, roomId: ROOM },
    ]);

    expect(result.ok).toBe(false);
    expect(result.placed).toBe(1);
    expect(result.refused).toEqual(['Ada is too old for this group.']);
    expect(result.message).toContain('Placed 1 of 2.');
  });

  it('places nothing and says so when there are no rows', async () => {
    const result = await applyAutoPlacementAction(SESSION_ID, []);

    expect(services.groups.assign).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, message: '0 campers are placed.', placed: 0, refused: [] });
  });
});
