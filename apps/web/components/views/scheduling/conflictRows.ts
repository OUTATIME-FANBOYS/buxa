import type { ConflictReportResult } from '@buxa/server/scheduling/SchedulingService';
import { formatCampDateTime, type BookingSpan } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import type { ConflictItem } from '@/components/components/scheduling';
import type { BookingNames } from './bookingRows';

/** The clash report as two lists of rows, one by resource and one by staff member, with times in the camp's time. */
export function toConflictItems(
  report: ConflictReportResult,
  spans: readonly BookingSpan[],
  names: BookingNames,
  timeZone: string,
  clockFormat: ClockFormat,
): { byResource: ConflictItem[]; byStaff: ConflictItem[] } {
  const labelOf = (id: string): string => spans.find(span => span.id === id)?.label ?? 'Another booking';

  const byResource = report.pools.map(clash => ({
    key: `pool-${clash.poolId}-${clash.startsAt}`,
    name: names.poolName.get(clash.poolId) ?? 'Unknown resource',
    from: formatCampDateTime(clash.startsAt, timeZone, clockFormat),
    to: formatCampDateTime(clash.endsAt, timeZone, clockFormat),
    detail: `Needs ${clash.usage} of ${clash.capacity} units`,
    bookings: clash.bookingIds.map(labelOf),
  }));

  const byStaff = report.staff.map(clash => ({
    key: `staff-${clash.personId}-${clash.startsAt}`,
    name: names.personName.get(clash.personId) ?? 'Unknown person',
    from: formatCampDateTime(clash.startsAt, timeZone, clockFormat),
    to: formatCampDateTime(clash.endsAt, timeZone, clockFormat),
    detail: `${clash.bookingIds.length} bookings overlap`,
    bookings: clash.bookingIds.map(labelOf),
  }));

  return { byResource, byStaff };
}
