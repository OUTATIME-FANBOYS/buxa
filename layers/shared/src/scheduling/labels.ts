import type { ClockFormat, RuleKind, RuleViolation } from '@buxa/domain';
import type { Rule } from '@buxa/contracts';
import { formatCampDateTime } from '../time';

/*
 * Plain-language copy for camp rules and their breaches. Kept here so the rules list, the booking refusal and the tests read the
 * same words.
 */

export const RULE_KIND_LABEL: Record<RuleKind, string> = {
  'working-hours': 'Working hours',
  'rest-period': 'Rest between bookings',
  'opening-hours': 'Opening hours',
};

/** One rule as a sentence, for the rules list. `poolName` names the resource an opening-hours rule is for. */
export function describeRule(rule: Rule, poolName: (poolId: string) => string): string {
  switch (rule.kind) {
    case 'working-hours':
      return `Up to ${rule.maxHours} hours a day for each person.`;
    case 'rest-period':
      return `At least ${rule.minHours} hours of rest between one booking and the next, for each person.`;
    case 'opening-hours':
      return `${poolName(rule.subjectId)} may be booked only inside its opening hours (${rule.windows.length} ${rule.windows.length === 1 ? 'window' : 'windows'}).`;
  }
}

/** What a breach of a rule means, for the person who is refused. */
export const VIOLATION_LABEL: Record<RuleKind, string> = {
  'working-hours': 'This person would work more hours in one day than the camp allows.',
  'rest-period': 'This person would have less rest between bookings than the camp allows.',
  'opening-hours': 'This resource would be booked outside its opening hours.',
};

export const violationLabel = (violation: RuleViolation): string => VIOLATION_LABEL[violation.kind];

/**
 * How a booking is named in a clash and in lists: who it is for (or "Unassigned"), how many units, and when, in the camp's time.
 * For example "Rosa Delgado, 3 units, 12 Dec, 09:00 to 12 Dec, 11:00".
 */
export function bookingLabel(
  booking: { quantity: number; startsAt: string; endsAt: string; personName?: string | null },
  timeZone: string,
  clockFormat: ClockFormat,
): string {
  const who = booking.personName ? booking.personName : 'Unassigned';
  const units = `${booking.quantity} ${booking.quantity === 1 ? 'unit' : 'units'}`;

  return `${who}, ${units}, ${formatCampDateTime(booking.startsAt, timeZone, clockFormat)} to ${formatCampDateTime(booking.endsAt, timeZone, clockFormat)}`;
}
