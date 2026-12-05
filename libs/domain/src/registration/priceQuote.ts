/**
 * The session discount and the price a child is quoted (issue #459, discount rules).
 *
 * A session may carry a discount: a percentage (a whole number from 1 to 99) or an amount in the session's currency (less than the
 * price). The discounted price applies on the discount's `until` day and before it, in the camp's time zone: a purchase on that day
 * gets it, and a purchase the day after gets the full price. Pure: the service passes the instant and the zone in.
 *
 * Rounding: a percentage discount gives a discounted price in minor units, rounded half up (0.5 goes up to the next minor unit).
 * The amount discount is exact, so it needs no rounding.
 */

import { toLocalDate, type LocalDate } from '../people/localDate';
import type { SessionPrice } from './sessionRules';

export const DISCOUNT_TYPES = ['percentage', 'amount'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const MIN_DISCOUNT_PERCENTAGE = 1;
export const MAX_DISCOUNT_PERCENTAGE = 99;

/** A session discount as stored: its type, its value, and the last camp-local day it applies (inclusive). */
export interface SessionDiscount {
  type: DiscountType;
  /** A whole percentage (percentage), or minor units in the session's currency (amount). */
  value: number;
  /** The last day the discounted price applies, YYYY-MM-DD in the camp's time zone. Inclusive. */
  until: LocalDate;
}

/** The discount as a form or a row may hold it: each part may be missing. */
export interface DiscountInput {
  type: DiscountType | null;
  value: number | null;
}

export type DiscountRefusal =
  'discount_without_price' | 'percentage_out_of_range' | 'amount_not_positive' | 'amount_not_below_price';

/**
 * Checks a discount against its session's price (no clock, no zone). Returns the first refusal, or null when the discount is fine or
 * there is no discount. A discount with a type but no value (or the reverse) is the contract's concern, not this rule's.
 */
export function refuseDiscount(price: { priceMinor: number } | null, discount: DiscountInput): DiscountRefusal | null {
  if (discount.type === null || discount.value === null) {
    return null;
  }
  if (price === null) {
    return 'discount_without_price';
  }
  if (discount.type === 'percentage') {
    const whole = Number.isInteger(discount.value);
    const inRange = discount.value >= MIN_DISCOUNT_PERCENTAGE && discount.value <= MAX_DISCOUNT_PERCENTAGE;

    return whole && inRange ? null : 'percentage_out_of_range';
  }
  if (discount.value < 1) {
    return 'amount_not_positive';
  }

  return discount.value < price.priceMinor ? null : 'amount_not_below_price';
}

/** The price a purchase is quoted: the full list price, or the discounted price with its flag. */
export type PriceQuote =
  | { kind: 'no_price' }
  | { kind: 'refused'; reason: DiscountRefusal }
  | {
      kind: 'quoted';
      /** What the child is charged as quoted, in minor units. The discounted price when a discount applied. */
      priceMinor: number;
      priceCurrency: string;
      /** The session's full price, in minor units. Kept so the purchase shows what was taken off. */
      listPriceMinor: number;
      discountApplied: boolean;
    };

/**
 * The quoted price for a purchase made at `purchasedAt`. The discount applies when the purchase day in `timeZone` is on or before
 * the discount's `until` day. A session with no price has no quote. A discount that is refused is refused, never quietly dropped.
 */
export function quoteSessionPrice(
  session: { price: SessionPrice | null; discount: SessionDiscount | null },
  purchasedAt: Date,
  timeZone: string,
): PriceQuote {
  const { price, discount } = session;
  if (price === null) {
    if (discount !== null) {
      return { kind: 'refused', reason: 'discount_without_price' };
    }

    return { kind: 'no_price' };
  }
  const list = { priceCurrency: price.priceCurrency, listPriceMinor: price.priceMinor };
  if (discount === null) {
    return { kind: 'quoted', ...list, priceMinor: price.priceMinor, discountApplied: false };
  }
  const refusal = refuseDiscount(price, discount);
  if (refusal !== null) {
    return { kind: 'refused', reason: refusal };
  }
  const purchaseDay = toLocalDate(purchasedAt, timeZone);
  if (purchaseDay > discount.until) {
    return { kind: 'quoted', ...list, priceMinor: price.priceMinor, discountApplied: false };
  }

  return {
    kind: 'quoted',
    ...list,
    priceMinor: discountedMinor(price.priceMinor, discount),
    discountApplied: true,
  };
}

/** The charged amount under a discount that applies. Percentage: round half up to the minor unit. Amount: the price less the amount. */
function discountedMinor(priceMinor: number, discount: SessionDiscount): number {
  if (discount.type === 'amount') {
    return priceMinor - discount.value;
  }

  // price * (100 - p) / 100, rounded half up: floor((x + 50) / 100) for an integer x. Exact for every amount the money range allows.
  return Math.floor((priceMinor * (100 - discount.value) + 50) / 100);
}
