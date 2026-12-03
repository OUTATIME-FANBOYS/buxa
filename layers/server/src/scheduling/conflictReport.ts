import { findCapacityConflicts, type CapacityConflict, type PoolBooking } from '@buxa/domain';
import type { Booking, ConflictReport, Resource } from '@buxa/contracts';
import { intervalOf } from './bookingDecision';
import type { ConflictReportResult, StaffConflict } from './SchedulingService';

/*
 * The conflict report for a range of bookings. Pools use the domain capacity sweep with the pool's units as capacity. Staff use the
 * same sweep with each person as a pool of one unit, so two overlapping bookings of one person are a conflict.
 */

export const toConflictReport = (conflict: CapacityConflict): ConflictReport => ({
  poolId: conflict.poolId,
  startsAt: new Date(conflict.interval.start).toISOString(),
  endsAt: new Date(conflict.interval.end).toISOString(),
  usage: conflict.usage,
  capacity: conflict.capacity,
  bookingIds: conflict.bookingIds,
});

export function buildConflictReport(pools: readonly Resource[], bookings: readonly Booking[]): ConflictReportResult {
  const poolBookings: PoolBooking[] = bookings.map(booking => ({
    id: booking.id,
    poolId: booking.poolId,
    quantity: booking.quantity,
    interval: intervalOf(booking),
  }));
  const poolConflicts = findCapacityConflicts(
    pools.map(pool => ({ id: pool.id, quantity: pool.units })),
    poolBookings,
  ).map(toConflictReport);

  const people = [...new Set(bookings.flatMap(booking => (booking.personId === undefined ? [] : [booking.personId])))];
  const staffBookings: PoolBooking[] = bookings.flatMap(booking =>
    booking.personId === undefined
      ? []
      : [{ id: booking.id, poolId: booking.personId, quantity: 1, interval: intervalOf(booking) }],
  );
  const staff: StaffConflict[] = findCapacityConflicts(
    people.map(personId => ({ id: personId, quantity: 1 })),
    staffBookings,
  ).map(conflict => ({
    personId: conflict.poolId,
    startsAt: new Date(conflict.interval.start).toISOString(),
    endsAt: new Date(conflict.interval.end).toISOString(),
    bookingIds: conflict.bookingIds,
  }));

  return { pools: poolConflicts, staff };
}
