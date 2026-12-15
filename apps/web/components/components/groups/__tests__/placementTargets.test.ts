import { describe, expect, it } from 'vitest';
import type { Group, Room } from '@buxa/contracts';
import { commonTarget, freePlaces, roomFor, suggestedGroup } from '../placementTargets';

const group = (
  id: string,
  name: string,
  capacity: number,
  campers: number,
  lastRoomId: string | null = null,
): Group => ({
  id,
  sessionId: 's1',
  name,
  capacity,
  ratioCampers: null,
  ageRange: null,
  campers,
  staff: 0,
  lastRoomId,
});
const room = (id: string, name: string): Room => ({ id, sessionId: 's1', name, capacity: 10 }) as Room;

const juniors = group('g1', 'Juniors', 10, 5, 'r2');
const middles = group('g2', 'Middles', 8, 5);
const seniors = group('g3', 'Seniors', 6, 0);
const groups = [juniors, middles, seniors];

describe('freePlaces', () => {
  it('counts the places left, and never goes below zero', () => {
    expect(freePlaces(juniors)).toBe(5);
    expect(freePlaces(group('x', 'Full', 4, 6))).toBe(0);
  });
});

describe('suggestedGroup', () => {
  it('picks the fitting group with the most free places', () => {
    expect(suggestedGroup({ id: 'c', fittingGroupIds: ['g1', 'g3'] }, groups)?.id).toBe('g3');
  });

  it('breaks a tie by name, then id', () => {
    const a = group('a', 'Alpha', 10, 5);
    const b = group('b', 'Beta', 10, 5);
    expect(suggestedGroup({ id: 'c', fittingGroupIds: ['b', 'a'] }, [b, a])?.id).toBe('a');
  });

  it('returns null when no group fits the age', () => {
    expect(suggestedGroup({ id: 'c', fittingGroupIds: [] }, groups)).toBeNull();
  });
});

describe('commonTarget', () => {
  it('returns the group most of the campers suggest', () => {
    const campers = [
      { id: 'c1', fittingGroupIds: ['g1'] },
      { id: 'c2', fittingGroupIds: ['g1', 'g2'] },
      { id: 'c3', fittingGroupIds: ['g3'] },
    ];
    expect(commonTarget(campers, groups)?.id).toBe('g1');
  });

  it('breaks a vote tie by the earlier group in the list', () => {
    const campers = [
      { id: 'c1', fittingGroupIds: ['g2'] },
      { id: 'c2', fittingGroupIds: ['g1'] },
    ];
    expect(commonTarget(campers, groups)?.id).toBe('g1');
  });

  it('returns null when nobody has a suggestion', () => {
    expect(commonTarget([{ id: 'c1', fittingGroupIds: [] }], groups)).toBeNull();
  });
});

describe('roomFor', () => {
  const rooms = [room('r1', 'Craft Barn'), room('r2', 'Lake Cabin')];

  it('uses the room of the last placement when it still exists', () => {
    expect(roomFor(juniors, rooms)?.id).toBe('r2');
  });

  it('falls back to the first room, then to null with no rooms', () => {
    expect(roomFor(seniors, rooms)?.id).toBe('r1');
    expect(roomFor(seniors, [])).toBeNull();
  });
});
