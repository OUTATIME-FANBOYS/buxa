import { describe, expect, it } from 'vitest';
import { quoteSessionPrice, refuseDiscount, type SessionDiscount } from './priceQuote';

// 450.00 USD is 45000 minor units. The camp runs in New York (UTC-4 in July).
const PRICE = { priceMinor: 45000, priceCurrency: 'USD' };
const TZ = 'America/New_York';
const percent = (value: number, until = '2027-07-09'): SessionDiscount => ({ type: 'percentage', value, until });
const amount = (value: number, until = '2027-07-09'): SessionDiscount => ({ type: 'amount', value, until });
// 12:00 in New York on the given camp day.
const onDay = (day: string) => new Date(`${day}T16:00:00.000Z`);

describe('quoteSessionPrice: timing (the until day is inclusive, in the camp time zone)', () => {
  it('quotes the discounted price on a day before the until date', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: percent(10) }, onDay('2027-07-05'), TZ)).toEqual({
      kind: 'quoted',
      priceMinor: 40500,
      priceCurrency: 'USD',
      listPriceMinor: 45000,
      discountApplied: true,
    });
  });

  it('quotes the discounted price on the until date itself', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: percent(10) }, onDay('2027-07-09'), TZ)).toMatchObject({
      kind: 'quoted',
      priceMinor: 40500,
      discountApplied: true,
    });
  });

  it('quotes the full price the day after the until date', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: percent(10) }, onDay('2027-07-10'), TZ)).toEqual({
      kind: 'quoted',
      priceMinor: 45000,
      priceCurrency: 'USD',
      listPriceMinor: 45000,
      discountApplied: false,
    });
  });

  it('reads the day in the camp zone, not in UTC: late on the until day in New York is still the until day', () => {
    // 23:30 in New York on 9 July is 03:30 UTC on 10 July. The camp's day is the 9th, so the discount still applies.
    const lateNewYork = new Date('2027-07-10T03:30:00.000Z');
    expect(quoteSessionPrice({ price: PRICE, discount: percent(10) }, lateNewYork, TZ)).toMatchObject({
      discountApplied: true,
    });
  });
});

describe('quoteSessionPrice: amounts and rounding', () => {
  it('takes an amount off the price exactly', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: amount(5000) }, onDay('2027-07-01'), TZ)).toMatchObject({
      kind: 'quoted',
      priceMinor: 40000,
      listPriceMinor: 45000,
      discountApplied: true,
    });
  });

  it('rounds a percentage half up to the minor unit (0.5 goes up)', () => {
    // 10.05 at 10% off is 9.045, which rounds half up to 9.05: 905 minor units. Round-half-even or floor would give 904.
    const quote = quoteSessionPrice(
      { price: { priceMinor: 1005, priceCurrency: 'USD' }, discount: percent(10) },
      onDay('2027-07-01'),
      TZ,
    );
    expect(quote).toMatchObject({ kind: 'quoted', priceMinor: 905, discountApplied: true });
  });

  it('keeps an exact percentage exact', () => {
    expect(
      quoteSessionPrice(
        { price: { priceMinor: 1000, priceCurrency: 'USD' }, discount: percent(25) },
        onDay('2027-07-01'),
        TZ,
      ),
    ).toMatchObject({ priceMinor: 750 });
  });

  it('rounds the very small case half up too: 1 minor unit at 99% off stays 0, and 100 minor units at 99% off is 1', () => {
    expect(
      quoteSessionPrice(
        { price: { priceMinor: 100, priceCurrency: 'USD' }, discount: percent(99) },
        onDay('2027-07-01'),
        TZ,
      ),
    ).toMatchObject({ priceMinor: 1 });
    expect(
      quoteSessionPrice(
        { price: { priceMinor: 1, priceCurrency: 'USD' }, discount: percent(99) },
        onDay('2027-07-01'),
        TZ,
      ),
    ).toMatchObject({ priceMinor: 0 });
  });
});

describe('quoteSessionPrice: no discount, no price', () => {
  it('quotes the full price when there is no discount', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: null }, onDay('2027-07-01'), TZ)).toEqual({
      kind: 'quoted',
      priceMinor: 45000,
      priceCurrency: 'USD',
      listPriceMinor: 45000,
      discountApplied: false,
    });
  });

  it('has no quote for a session with no price', () => {
    expect(quoteSessionPrice({ price: null, discount: null }, onDay('2027-07-01'), TZ)).toEqual({ kind: 'no_price' });
  });
});

describe('quoteSessionPrice and refuseDiscount: an invalid discount is refused', () => {
  it('refuses a discount on a session with no price', () => {
    expect(quoteSessionPrice({ price: null, discount: percent(10) }, onDay('2027-07-01'), TZ)).toEqual({
      kind: 'refused',
      reason: 'discount_without_price',
    });
    expect(refuseDiscount(null, { type: 'percentage', value: 10 })).toBe('discount_without_price');
  });

  it('refuses a percentage outside 1 to 99, and a fraction', () => {
    for (const value of [0, 100, -5, 12.5]) {
      expect(refuseDiscount(PRICE, { type: 'percentage', value })).toBe('percentage_out_of_range');
    }
    expect(refuseDiscount(PRICE, { type: 'percentage', value: 1 })).toBeNull();
    expect(refuseDiscount(PRICE, { type: 'percentage', value: 99 })).toBeNull();
  });

  it('refuses an amount that is not above zero, and one that is not less than the price', () => {
    expect(refuseDiscount(PRICE, { type: 'amount', value: 0 })).toBe('amount_not_positive');
    expect(refuseDiscount(PRICE, { type: 'amount', value: 45000 })).toBe('amount_not_below_price');
    expect(refuseDiscount(PRICE, { type: 'amount', value: 46000 })).toBe('amount_not_below_price');
    expect(refuseDiscount(PRICE, { type: 'amount', value: 44999 })).toBeNull();
  });

  it('a refused discount gives a refused quote, not a full price', () => {
    expect(quoteSessionPrice({ price: PRICE, discount: amount(45000) }, onDay('2027-07-01'), TZ)).toEqual({
      kind: 'refused',
      reason: 'amount_not_below_price',
    });
  });
});
