import { describe, expect, it } from 'vitest';
import {
  CampSizeSchema,
  ClassInputSchema,
  ClassInstructorSchema,
  MAX_CLASS_INSTRUCTORS,
  NewSessionInputSchema,
} from './classes';

const ID = '88888888-8888-4888-8888-888888888888';
const times = { startsAt: '2027-07-05T09:00:00+10:00', endsAt: '2027-07-05T12:00:00+10:00' };
const classFields = {
  name: 'Robotics',
  ageRange: { minAge: 8, maxAge: 12 },
  capacity: 12,
  location: 'Lab 1',
  instructorIds: [] as string[],
};
const session = { name: 'Summer camp', description: '', startsOn: '2027-07-01', endsOn: '2027-07-31' };

describe('class instructor names', () => {
  it('trims the name', () => {
    expect(ClassInstructorSchema.parse({ id: ID, name: '  Ana Ruiz  ' })).toEqual({ id: ID, name: 'Ana Ruiz' });
  });

  it('refuses an empty name, or one that is only spaces', () => {
    expect(ClassInstructorSchema.safeParse({ id: ID, name: '' }).success).toBe(false);
    expect(ClassInstructorSchema.safeParse({ id: ID, name: '   ' }).success).toBe(false);
  });

  it('refuses a name longer than 120 characters, and accepts exactly 120', () => {
    expect(ClassInstructorSchema.safeParse({ id: ID, name: 'a'.repeat(120) }).success).toBe(true);
    expect(ClassInstructorSchema.safeParse({ id: ID, name: 'a'.repeat(121) }).success).toBe(false);
  });
});

describe('class instructor count', () => {
  it('allows up to the maximum on input, and refuses one more', () => {
    const ids = (n: number) =>
      Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(
      ClassInputSchema.safeParse({ ...classFields, ...times, instructorIds: ids(MAX_CLASS_INSTRUCTORS) }).success,
    ).toBe(true);
    expect(
      ClassInputSchema.safeParse({ ...classFields, ...times, instructorIds: ids(MAX_CLASS_INSTRUCTORS + 1) }).success,
    ).toBe(false);
  });
});

describe('camp size (the places in a class): a whole number from 3 to 30', () => {
  it.each([3, 15, 30])('accepts %i', n => {
    expect(CampSizeSchema.safeParse(n).success).toBe(true);
  });

  it.each([2, 31, 3.5, 0, -4, Number.NaN])('refuses %s, with the message the form shows', n => {
    const result = CampSizeSchema.safeParse(n);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Camp Size must be a whole number from 3 to 30.');
    }
  });

  it('is enforced on a class input, so the server does not trust the browser', () => {
    expect(ClassInputSchema.safeParse({ ...classFields, ...times, capacity: 31 }).success).toBe(false);
    expect(ClassInputSchema.safeParse({ ...classFields, ...times, capacity: 2 }).success).toBe(false);
    expect(ClassInputSchema.safeParse({ ...classFields, ...times, capacity: 3 }).success).toBe(true);
  });
});

describe('class ages: whole numbers from 3 to 20, on input', () => {
  const withAges = (minAge: number, maxAge: number) =>
    ClassInputSchema.safeParse({ ...classFields, ...times, ageRange: { minAge, maxAge } });

  it.each([3, 8, 20])('accepts %i as a youngest and oldest age', n => {
    expect(withAges(n, 20).success).toBe(true);
    expect(withAges(3, n).success).toBe(n >= 3);
  });

  it.each([2, 21, 0, 120, 8.5])('refuses %s, with the message the form shows', n => {
    const result = withAges(n, 20);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map(i => i.message)).toContain('Ages are whole numbers from 3 to 20.');
    }
    expect(withAges(3, n).success).toBe(false);
  });

  it('keeps the youngest age at or below the oldest', () => {
    expect(withAges(12, 8).success).toBe(false);
  });
});

describe('class time range', () => {
  it('refuses a class that ends before it starts, on the end field', () => {
    const r = ClassInputSchema.safeParse({ ...classFields, startsAt: times.endsAt, endsAt: times.startsAt });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0]?.path).toEqual(['endsAt']);
    }
  });
});

describe('session date range (the parent)', () => {
  it('accepts a session on one day, and refuses one that ends before its first day', () => {
    expect(NewSessionInputSchema.safeParse({ ...session, endsOn: session.startsOn }).success).toBe(true);
    expect(NewSessionInputSchema.safeParse({ ...session, startsOn: '2027-07-10', endsOn: '2027-07-09' }).success).toBe(
      false,
    );
  });

  it('refuses a date that is not a calendar day', () => {
    expect(NewSessionInputSchema.safeParse({ ...session, startsOn: '2027-7-1' }).success).toBe(false);
  });
});

describe('session discount (issue #459)', () => {
  const priced = { ...session, priceMinor: 45000, priceCurrency: 'USD' };
  const messagesOf = (input: unknown) => {
    const result = NewSessionInputSchema.safeParse(input);

    return result.success ? [] : result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`);
  };

  it('accepts a percentage, an amount and no discount on a priced session, with the until day on or before the start', () => {
    const until = '2027-07-01';
    expect(
      NewSessionInputSchema.safeParse({
        ...priced,
        discountType: 'percentage',
        discountValue: 10,
        discountUntil: until,
      }).success,
    ).toBe(true);
    expect(
      NewSessionInputSchema.safeParse({ ...priced, discountType: 'amount', discountValue: 5000, discountUntil: until })
        .success,
    ).toBe(true);
    expect(NewSessionInputSchema.safeParse(priced).success).toBe(true);
  });

  it('refuses a discount on a session with no price, in plain words', () => {
    expect(
      messagesOf({ ...session, discountType: 'percentage', discountValue: 10, discountUntil: '2027-07-01' }),
    ).toEqual(['discountValue: Give the session a price before you add a discount.']);
  });

  it('refuses a percentage outside 1 to 99', () => {
    for (const value of [0, 100]) {
      expect(
        messagesOf({ ...priced, discountType: 'percentage', discountValue: value, discountUntil: '2027-07-01' }),
      ).toEqual(['discountValue: A percentage discount is a whole number from 1 to 99.']);
    }
  });

  it('refuses an amount that is not less than the price', () => {
    expect(
      messagesOf({ ...priced, discountType: 'amount', discountValue: 45000, discountUntil: '2027-07-01' }),
    ).toEqual(['discountValue: The discount must be less than the price.']);
  });

  it('refuses an until day later than the session starts, when registration closes', () => {
    expect(
      messagesOf({ ...priced, discountType: 'percentage', discountValue: 10, discountUntil: '2027-07-02' }),
    ).toEqual(['discountUntil: The discount must end on or before the session starts, when registration closes.']);
  });

  it('refuses a discount with some of its parts missing', () => {
    expect(messagesOf({ ...priced, discountType: 'percentage', discountValue: 10 })).toEqual([
      'discountType: Choose the discount type, its value and the day it applies until, or leave all three blank.',
    ]);
  });

  it('refuses a currency that is not three letters', () => {
    expect(NewSessionInputSchema.safeParse({ ...session, priceMinor: 100, priceCurrency: 'US' }).success).toBe(false);
  });
});
