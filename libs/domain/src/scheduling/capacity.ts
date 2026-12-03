import type { Interval } from './interval';

/** An inventory pool (for example, 12 canoes). `quantity` is the number of units the pool holds. */
export interface InventoryPool {
  id: string;
  quantity: number;
}

/** One use of a pool: `quantity` units (a positive whole number) for `interval`. Booking ids are unique. */
export interface PoolBooking {
  id: string;
  poolId: string;
  quantity: number;
  interval: Interval;
}

/**
 * A span where the active bookings of one pool need more units than the pool has. `bookingIds` are every booking active at some
 * moment of the span, sorted. `usage` is the highest number of units in use during the span.
 */
export interface CapacityConflict {
  poolId: string;
  interval: Interval;
  bookingIds: string[];
  usage: number;
  capacity: number;
}

interface SweepSpan {
  interval: Interval;
  bookingIds: string[];
  usage: number;
}

interface SweepResult {
  spans: SweepSpan[];
  peak: number;
}

interface OpenSpan {
  start: number;
  ids: Set<string>;
  peak: number;
}

interface BoundaryEvent {
  at: number;
  booking: PoolBooking;
  starts: boolean;
}

function boundaryEvents(bookings: readonly PoolBooking[]): BoundaryEvent[] {
  return bookings
    .flatMap(booking => [
      { at: booking.interval.start, booking, starts: true },
      { at: booking.interval.end, booking, starts: false },
    ])
    .sort((a, b) => a.at - b.at);
}

/**
 * One pass over the sorted boundary events of a pool. All events at one instant are applied together, ends before starts, so two
 * bookings that touch (one ends at the instant the other starts) never count together. The usage is then compared with the capacity
 * for the stretch that runs until the next instant.
 */
function sweep(bookings: readonly PoolBooking[], capacity: number): SweepResult {
  const events = boundaryEvents(bookings);
  const active = new Map<string, number>();
  const spans: SweepSpan[] = [];
  let usage = 0;
  let peak = 0;
  let open: OpenSpan | null = null;
  let index = 0;

  while (index < events.length) {
    const at = events[index].at;
    const group: BoundaryEvent[] = [];

    while (index < events.length && events[index].at === at) {
      group.push(events[index]);
      index += 1;
    }

    const starting = group.filter(event => event.starts).map(event => event.booking);

    for (const event of group) {
      if (!event.starts) {
        active.delete(event.booking.id);
        usage -= event.booking.quantity;
      }
    }

    for (const booking of starting) {
      active.set(booking.id, booking.quantity);
      usage += booking.quantity;
    }

    peak = Math.max(peak, usage);

    if (usage > capacity) {
      if (open === null) {
        open = { start: at, ids: new Set(active.keys()), peak: usage };
      } else {
        for (const booking of starting) {
          open.ids.add(booking.id);
        }
      }

      open.peak = Math.max(open.peak, usage);
    } else if (open !== null) {
      spans.push({ interval: { start: open.start, end: at }, bookingIds: [...open.ids].sort(), usage: open.peak });
      open = null;
    }
  }

  return { spans, peak };
}

/** Every span where a pool is over capacity, pools in the order given and spans in time order. Touching bookings are not a conflict. */
export function findCapacityConflicts(
  pools: readonly InventoryPool[],
  bookings: readonly PoolBooking[],
): CapacityConflict[] {
  return pools.flatMap(pool => {
    const ofPool = bookings.filter(booking => booking.poolId === pool.id);

    return sweep(ofPool, pool.quantity).spans.map(span => ({
      poolId: pool.id,
      capacity: pool.quantity,
      ...span,
    }));
  });
}

/** The highest number of units of one pool in use at any moment. Bookings of other pools are ignored. */
export function peakUsage(poolId: string, bookings: readonly PoolBooking[]): number {
  return sweep(
    bookings.filter(booking => booking.poolId === poolId),
    Number.POSITIVE_INFINITY,
  ).peak;
}
