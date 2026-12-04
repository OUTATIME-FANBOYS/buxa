import { describe, expect, it } from 'vitest';
import { checkPoolSpan, type BookingSpan } from './clash';

const booking = (id: string, startsAt: string, endsAt: string, quantity = 1, poolId = 'canoes'): BookingSpan => ({
  id,
  poolId,
  quantity,
  startsAt,
  endsAt,
  label: `booking ${id}`,
});
const candidate = (startsAt: string, endsAt: string, quantity = 1, poolId = 'canoes') => ({
  poolId,
  quantity,
  startsAt,
  endsAt,
});

describe('checkPoolSpan: the clash preview', () => {
  it('reports every unit free when nothing is booked', () => {
    expect(checkPoolSpan(12, [], candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 3))).toEqual({
      remaining: 12,
      overCapacity: false,
      clashing: [],
    });
  });

  it('does not count bookings that only touch the candidate (end and start meet)', () => {
    const existing = [booking('a', '2027-01-01T07:00:00Z', '2027-01-01T09:00:00Z', 12)];
    const result = checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T10:00:00Z', 12));

    expect(result?.overCapacity).toBe(false);
    expect(result?.remaining).toBe(12);
  });

  it('shows the units left and reports an over-capacity clash with the booking named', () => {
    const existing = [booking('a', '2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 10)];
    const result = checkPoolSpan(12, existing, candidate('2027-01-01T10:00:00Z', '2027-01-01T12:00:00Z', 3));

    expect(result).toEqual({ remaining: 2, overCapacity: true, clashing: [existing[0]] });
  });

  it('ignores a busy hour that lies outside the candidate time', () => {
    const existing = [booking('a', '2027-01-01T06:00:00Z', '2027-01-01T07:00:00Z', 12)];
    const result = checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T10:00:00Z', 12));

    expect(result?.overCapacity).toBe(false);
    expect(result?.remaining).toBe(12);
  });

  it('measures the busiest moment inside the candidate time', () => {
    const existing = [
      booking('a', '2027-01-01T09:00:00Z', '2027-01-01T10:00:00Z', 4),
      booking('b', '2027-01-01T09:30:00Z', '2027-01-01T11:00:00Z', 5),
    ];
    const result = checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 4));

    // Peak is 9 units (both at 09:30). 9 + 4 = 13 > 12, so it is over capacity with 3 left.
    expect(result?.remaining).toBe(3);
    expect(result?.overCapacity).toBe(true);
    expect(result?.clashing.map(span => span.id)).toEqual(['a', 'b']);
  });

  it('exactly at the limit is allowed; one over is a clash', () => {
    const existing = [booking('a', '2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 11)];

    expect(
      checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 1))?.overCapacity,
    ).toBe(false);
    expect(
      checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 2))?.overCapacity,
    ).toBe(true);
  });

  it('ignores bookings of other pools', () => {
    const existing = [booking('a', '2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 12, 'kayaks')];
    const result = checkPoolSpan(12, existing, candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 12));

    expect(result?.overCapacity).toBe(false);
  });

  it('returns null while the candidate is incomplete', () => {
    expect(checkPoolSpan(12, [], candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 0))).toBeNull();
    expect(checkPoolSpan(12, [], candidate('2027-01-01T11:00:00Z', '2027-01-01T09:00:00Z', 1))).toBeNull();
    expect(checkPoolSpan(12, [], candidate('2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z', 1, ''))).toBeNull();
  });
});
