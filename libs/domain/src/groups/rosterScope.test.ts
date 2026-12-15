import { describe, expect, it } from 'vitest';
import { narrowRoster, parseRosterScope, rosterScopeQuery, type Roster } from './roster';

const GROUP_A = '11111111-1111-4111-8111-111111111111';
const GROUP_B = '22222222-2222-4222-8222-222222222222';
const ROOM_1 = '33333333-3333-4333-8333-333333333333';
const ROOM_2 = '44444444-4444-4444-8444-444444444444';

const roster: Roster = {
  groups: [
    {
      id: GROUP_A,
      name: 'Hawks',
      rooms: [
        { id: ROOM_1, name: 'Lodge 1', members: [{ personId: 'p1', name: 'Ada', role: 'camper' }] },
        { id: ROOM_2, name: 'Lodge 2', members: [{ personId: 'p2', name: 'Ben', role: 'camper' }] },
      ],
    },
    {
      id: GROUP_B,
      name: 'Owls',
      rooms: [{ id: ROOM_2, name: 'Lodge 2', members: [{ personId: 'p3', name: 'Cy', role: 'staff' }] }],
    },
  ],
};

describe('parseRosterScope', () => {
  it('reads a group or a room id, and falls back to the whole session for anything else', () => {
    expect(parseRosterScope({ group: GROUP_A })).toEqual({ kind: 'group', groupId: GROUP_A });
    expect(parseRosterScope({ room: ROOM_1 })).toEqual({ kind: 'room', roomId: ROOM_1 });
    expect(parseRosterScope({ group: 'not-an-id' })).toEqual({ kind: 'session' });
    expect(parseRosterScope({})).toEqual({ kind: 'session' });
  });
});

describe('rosterScopeQuery', () => {
  it('builds the query the parser reads back', () => {
    for (const scope of [
      { kind: 'session' },
      { kind: 'group', groupId: GROUP_A },
      { kind: 'room', roomId: ROOM_1 },
    ] as const) {
      const query = rosterScopeQuery(scope);
      const params = new URLSearchParams(query);

      expect(
        parseRosterScope({ group: params.get('group') ?? undefined, room: params.get('room') ?? undefined }),
      ).toEqual(scope);
    }
  });
});

describe('narrowRoster', () => {
  it('keeps the whole roster for the session scope', () => {
    expect(narrowRoster(roster, { kind: 'session' })).toEqual(roster);
  });

  it('keeps only the chosen group', () => {
    expect(narrowRoster(roster, { kind: 'group', groupId: GROUP_B }).groups.map(group => group.name)).toEqual(['Owls']);
  });

  it('keeps only the chosen room, and drops a group with nothing left in it', () => {
    const narrowed = narrowRoster(roster, { kind: 'room', roomId: ROOM_1 });

    expect(narrowed.groups.map(group => group.name)).toEqual(['Hawks']);
    expect(narrowed.groups[0].rooms.map(room => room.name)).toEqual(['Lodge 1']);
  });

  it('shows the room in every group that uses it', () => {
    const narrowed = narrowRoster(roster, { kind: 'room', roomId: ROOM_2 });

    expect(narrowed.groups.map(group => group.name)).toEqual(['Hawks', 'Owls']);
  });
});
