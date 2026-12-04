import type { DiscountType } from '@buxa/domain';
import type { AuditData } from '../shared/audit/types';

/** A session's editable details, as stored. Dates are YYYY-MM-DD, or null before a class has one. */
export interface SessionDetails {
  name: string;
  description: string;
  startsOn: string | null;
  endsOn: string | null;
  isPublic: boolean;
  /** The price per child in minor units, and its currency (issue #459). Both null when the session has no price. */
  priceMinor: number | null;
  priceCurrency: string | null;
  /** The session's age range (issue #459). Null when not set. */
  ageMin: number | null;
  ageMax: number | null;
  /** The session's discount (issue #459): its type, its value, and the last day it applies. All null when there is none. */
  discountType: DiscountType | null;
  discountValue: number | null;
  discountUntil: string | null;
}

/** True when no detail differs, so an unchanged save writes no audit entry. */
export function sameSessionDetails(a: SessionDetails, b: SessionDetails): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.startsOn === b.startsOn &&
    a.endsOn === b.endsOn &&
    a.isPublic === b.isPublic &&
    a.priceMinor === b.priceMinor &&
    a.priceCurrency === b.priceCurrency &&
    a.ageMin === b.ageMin &&
    a.ageMax === b.ageMax &&
    a.discountType === b.discountType &&
    a.discountValue === b.discountValue &&
    a.discountUntil === b.discountUntil
  );
}

/**
 * The audit entry for a session edit. Audit data is flat, so the old and the new values are written side by side as `previous*`
 * and plain fields.
 */
export function sessionEditAudit(before: SessionDetails, after: SessionDetails): AuditData {
  return {
    previousName: before.name,
    name: after.name,
    previousDescription: before.description,
    description: after.description,
    previousStartsOn: before.startsOn,
    startsOn: after.startsOn,
    previousEndsOn: before.endsOn,
    endsOn: after.endsOn,
    previousIsPublic: before.isPublic,
    isPublic: after.isPublic,
    previousPriceMinor: before.priceMinor,
    priceMinor: after.priceMinor,
    previousPriceCurrency: before.priceCurrency,
    priceCurrency: after.priceCurrency,
    previousAgeMin: before.ageMin,
    ageMin: after.ageMin,
    previousAgeMax: before.ageMax,
    ageMax: after.ageMax,
    previousDiscountType: before.discountType,
    discountType: after.discountType,
    previousDiscountValue: before.discountValue,
    discountValue: after.discountValue,
    previousDiscountUntil: before.discountUntil,
    discountUntil: after.discountUntil,
  };
}
