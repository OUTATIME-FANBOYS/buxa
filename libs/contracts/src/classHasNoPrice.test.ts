import { describe, expect, it } from 'vitest';
import { ClassInputSchema, ClassSchema, NewSeriesInputSchema, SeriesSchema } from './classes';

// A class has no price. Prices belong to the session (the camp run), which is handled in the registration flow.
describe('a class has no price', () => {
  it('its read and series schemas have no price field', () => {
    expect(Object.keys(ClassSchema.shape)).not.toContain('price');
    expect(Object.keys(SeriesSchema.shape)).not.toContain('price');
    expect(Object.keys(NewSeriesInputSchema.shape)).not.toContain('price');
  });

  it('a class input drops a price sent with it, so no price is ever stored', () => {
    const parsed = ClassInputSchema.parse({
      name: 'Painting',
      ageRange: { minAge: 8, maxAge: 12 },
      capacity: 10,
      location: 'Studio',
      startsAt: '2027-07-05T09:00:00+10:00',
      endsAt: '2027-07-05T12:00:00+10:00',
      price: { currency: 'AUD', regularMinor: 45000, earlyBirdMinor: null, earlyBirdUntil: null },
    });
    expect(parsed).not.toHaveProperty('price');
  });
});
