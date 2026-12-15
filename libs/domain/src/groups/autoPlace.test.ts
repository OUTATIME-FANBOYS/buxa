import { describe, expect, it } from 'vitest';
import { planAutoPlacement, type PlannableGroup, type PlannableRoom } from './autoPlace';

const group = (over: Partial<PlannableGroup> & { id: string }): PlannableGroup => ({
  name: over.id,
  capacity: 10,
  campers: 0,
  lastRoomId: null,
  ...over,
});
const room = (over: Partial<PlannableRoom> & { id: string }): PlannableRoom => ({
  name: over.id,
  capacity: 10,
  campers: 0,
  ...over,
});

describe('planAutoPlacement', () => {
  it('suggests the fitting group with the most space left', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['a', 'b'] }],
      [group({ id: 'a', capacity: 10, campers: 6 }), group({ id: 'b', capacity: 10, campers: 2 })],
      [room({ id: 'r1' })],
    );
    expect(plan[0]?.groupId).toBe('b');
  });

  it('never suggests a group the camper does not fit, even with space', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['b'] }],
      [group({ id: 'a', capacity: 10, campers: 0 }), group({ id: 'b', capacity: 10, campers: 9 })],
      [room({ id: 'r1' })],
    );
    expect(plan[0]?.groupId).toBe('b');
  });

  it('gives null when no fitting group has space', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['a'] }],
      [group({ id: 'a', capacity: 2, campers: 2 })],
      [room({ id: 'r1' })],
    );
    expect(plan[0]).toEqual({ personId: 'p1', groupId: null, roomId: null });
  });

  it('prefers the group last room when it has space', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['a'] }],
      [group({ id: 'a', lastRoomId: 'r2' })],
      [room({ id: 'r1', name: 'Alpha' }), room({ id: 'r2', name: 'Zulu' })],
    );
    expect(plan[0]?.roomId).toBe('r2');
  });

  it('falls back to the first room by name with space when the last room is full', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['a'] }],
      [group({ id: 'a', lastRoomId: 'r2' })],
      [
        room({ id: 'r2', name: 'Zulu', capacity: 1, campers: 1 }),
        room({ id: 'r3', name: 'Mango' }),
        room({ id: 'r1', name: 'Alpha' }),
      ],
    );
    expect(plan[0]?.roomId).toBe('r1');
  });

  it('gives null room when every room is full, but still suggests the group', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['a'] }],
      [group({ id: 'a' })],
      [room({ id: 'r1', capacity: 1, campers: 1 })],
    );
    expect(plan[0]).toEqual({ personId: 'p1', groupId: 'a', roomId: null });
  });

  it('counts each suggestion so a plan never overfills a group or room', () => {
    const plan = planAutoPlacement(
      [
        { personId: 'p1', fittingGroupIds: ['a'] },
        { personId: 'p2', fittingGroupIds: ['a'] },
        { personId: 'p3', fittingGroupIds: ['a'] },
      ],
      [group({ id: 'a', capacity: 2 })],
      [room({ id: 'r1', capacity: 2 })],
    );
    expect(plan.map(p => p.groupId)).toEqual(['a', 'a', null]);
    expect(plan.map(p => p.roomId)).toEqual(['r1', 'r1', null]);
  });

  it('is stable: equal groups are broken by name, then id', () => {
    const plan = planAutoPlacement(
      [{ personId: 'p1', fittingGroupIds: ['x', 'y'] }],
      [group({ id: 'y', name: 'Beta' }), group({ id: 'x', name: 'Alpha' })],
      [room({ id: 'r1' })],
    );
    expect(plan[0]?.groupId).toBe('x');
  });

  it('takes no campers when there are none', () => {
    expect(planAutoPlacement([], [group({ id: 'a' })], [room({ id: 'r1' })])).toEqual([]);
  });
});
