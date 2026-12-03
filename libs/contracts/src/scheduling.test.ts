import { describe, expect, it } from 'vitest';
import { BookingInputSchema, BookingSchema, ConflictReportSchema, ResourceSchema, RuleSchema } from './scheduling';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER_ID = '7b1e2d3c-4a5b-4c6d-8e7f-901234567890';

describe('ResourceSchema', () => {
  it('accepts a named pool with a unit count and optional notes', () => {
    expect(ResourceSchema.safeParse({ id: ID, name: ' Canoes ', units: 12 }).data?.name).toBe('Canoes');
    expect(ResourceSchema.safeParse({ id: ID, name: 'Kiln', units: 1, notes: 'Room B' }).success).toBe(true);
  });

  it('refuses an empty name, zero or fractional units, and a bad id', () => {
    expect(ResourceSchema.safeParse({ id: ID, name: '   ', units: 3 }).success).toBe(false);
    expect(ResourceSchema.safeParse({ id: ID, name: 'Canoes', units: 0 }).success).toBe(false);
    expect(ResourceSchema.safeParse({ id: ID, name: 'Canoes', units: 2.5 }).success).toBe(false);
    expect(ResourceSchema.safeParse({ id: 'nope', name: 'Canoes', units: 2 }).success).toBe(false);
  });
});

describe('BookingSchema', () => {
  const base = {
    id: ID,
    poolId: OTHER_ID,
    quantity: 4,
    startsAt: '2026-07-01T09:00:00Z',
    endsAt: '2026-07-01T11:00:00Z',
  };

  it('accepts a booking with an optional person and reason', () => {
    expect(BookingSchema.safeParse(base).success).toBe(true);
    expect(BookingSchema.safeParse({ ...base, personId: ID, reason: 'Late start approved' }).success).toBe(true);
  });

  it('refuses a quantity of 0, a negative quantity and a fraction', () => {
    expect(BookingSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false);
    expect(BookingSchema.safeParse({ ...base, quantity: -1 }).success).toBe(false);
    expect(BookingSchema.safeParse({ ...base, quantity: 1.5 }).success).toBe(false);
  });

  it('refuses an end equal to or before the start', () => {
    const equal = BookingSchema.safeParse({ ...base, endsAt: base.startsAt });
    expect(equal.success).toBe(false);
    expect(equal.error?.issues[0]?.path).toEqual(['endsAt']);
    expect(BookingSchema.safeParse({ ...base, endsAt: '2026-07-01T08:00:00Z' }).success).toBe(false);
  });

  it('refuses times without a zone', () => {
    expect(BookingSchema.safeParse({ ...base, startsAt: '2026-07-01T09:00:00' }).success).toBe(false);
    expect(BookingSchema.safeParse({ ...base, startsAt: 'tomorrow' }).success).toBe(false);
  });

  it('the input has no id', () => {
    const input = { poolId: base.poolId, quantity: base.quantity, startsAt: base.startsAt, endsAt: base.endsAt };
    expect(BookingInputSchema.safeParse(input).success).toBe(true);
    expect(BookingInputSchema.safeParse({ ...input, endsAt: input.startsAt }).success).toBe(false);
  });
});

describe('RuleSchema', () => {
  it('accepts each of the three rule kinds, as the domain defines them', () => {
    expect(RuleSchema.safeParse({ kind: 'working-hours', maxHours: 10 }).success).toBe(true);
    expect(RuleSchema.safeParse({ kind: 'rest-period', minHours: 8 }).success).toBe(true);
    expect(
      RuleSchema.safeParse({
        kind: 'opening-hours',
        subjectId: ID,
        windows: [{ start: 1_000, end: 2_000 }],
      }).success,
    ).toBe(true);
  });

  it('refuses an unknown kind', () => {
    expect(RuleSchema.safeParse({ kind: 'curfew', maxHours: 10 }).success).toBe(false);
  });

  it('refuses a non-positive working-hours limit and a negative rest period', () => {
    expect(RuleSchema.safeParse({ kind: 'working-hours', maxHours: 0 }).success).toBe(false);
    expect(RuleSchema.safeParse({ kind: 'rest-period', minHours: -1 }).success).toBe(false);
  });

  it('refuses opening hours with no window, a window that does not end after it starts, or no resource', () => {
    expect(RuleSchema.safeParse({ kind: 'opening-hours', subjectId: ID, windows: [] }).success).toBe(false);
    expect(
      RuleSchema.safeParse({ kind: 'opening-hours', subjectId: ID, windows: [{ start: 2_000, end: 2_000 }] }).success,
    ).toBe(false);
    expect(RuleSchema.safeParse({ kind: 'opening-hours', windows: [{ start: 1, end: 2 }] }).success).toBe(false);
  });
});

describe('ConflictReportSchema', () => {
  const report = {
    poolId: ID,
    startsAt: '2026-07-01T09:00:00Z',
    endsAt: '2026-07-01T10:00:00Z',
    usage: 14,
    capacity: 12,
    bookingIds: [OTHER_ID, ID],
  };

  it('accepts a span where usage is over capacity', () => {
    expect(ConflictReportSchema.safeParse(report).success).toBe(true);
  });

  it('refuses usage that does not exceed capacity', () => {
    expect(ConflictReportSchema.safeParse({ ...report, usage: 12 }).success).toBe(false);
  });

  it('refuses a report with no bookings or a span that does not end after it starts', () => {
    expect(ConflictReportSchema.safeParse({ ...report, bookingIds: [] }).success).toBe(false);
    expect(ConflictReportSchema.safeParse({ ...report, endsAt: report.startsAt }).success).toBe(false);
  });
});
