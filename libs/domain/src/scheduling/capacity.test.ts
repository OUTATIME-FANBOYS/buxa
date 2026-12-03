import { describe, expect, it } from 'vitest';
import {
  type CapacityConflict,
  findCapacityConflicts,
  type InventoryPool,
  peakUsage,
  type PoolBooking,
} from './capacity';
import { type Interval, MS_PER_MINUTE } from './interval';

const DAY = Date.UTC(2027, 4, 10);
const minute = (m: number): number => DAY + m * MS_PER_MINUTE;
const span = (from: number, to: number): Interval => ({ start: minute(from), end: minute(to) });

const canoes: InventoryPool = { id: 'canoe', quantity: 2 };

function booking(id: string, quantity: number, from: number, to: number, poolId = 'canoe'): PoolBooking {
  return { id, poolId, quantity, interval: span(from, to) };
}

describe('findCapacityConflicts: under, at and over capacity', () => {
  it('reports nothing when usage stays under capacity', () => {
    expect(findCapacityConflicts([canoes], [booking('a', 1, 0, 60)])).toEqual([]);
  });

  it('reports nothing when usage reaches capacity exactly', () => {
    const bookings = [booking('a', 1, 0, 60), booking('b', 1, 30, 90)];

    expect(findCapacityConflicts([canoes], bookings)).toEqual([]);
    expect(peakUsage('canoe', bookings)).toBe(2);
  });

  it('reports the over-capacity span and the bookings active in it', () => {
    const bookings = [booking('a', 1, 0, 60), booking('b', 1, 30, 90), booking('c', 1, 45, 50)];

    expect(findCapacityConflicts([canoes], bookings)).toEqual<CapacityConflict[]>([
      {
        poolId: 'canoe',
        interval: span(45, 50),
        bookingIds: ['a', 'b', 'c'],
        usage: 3,
        capacity: 2,
      },
    ]);
  });

  it('keeps the booking that ends inside the span among the ids, and not one that only starts after it', () => {
    const bookings = [booking('a', 2, 0, 60), booking('b', 1, 30, 40), booking('c', 1, 50, 70)];
    const [conflict] = findCapacityConflicts([canoes], bookings);

    expect(conflict?.interval).toEqual(span(30, 40));
    expect(conflict?.bookingIds).toEqual(['a', 'b']);
  });

  it('counts quantities, not bookings', () => {
    const bookings = [booking('a', 2, 0, 60), booking('b', 1, 30, 90)];

    expect(findCapacityConflicts([canoes], bookings)).toEqual([
      { poolId: 'canoe', interval: span(30, 60), bookingIds: ['a', 'b'], usage: 3, capacity: 2 },
    ]);
  });
});

describe('findCapacityConflicts: touching bookings', () => {
  it('does not count a booking that starts when another ends', () => {
    const bookings = [booking('a', 2, 0, 60), booking('b', 2, 60, 120)];

    expect(findCapacityConflicts([canoes], bookings)).toEqual([]);
    expect(peakUsage('canoe', bookings)).toBe(2);
  });

  it('does not count touching bookings at an instant where three others also meet', () => {
    const bookings = [booking('a', 1, 0, 60), booking('b', 1, 0, 60), booking('c', 2, 60, 90)];

    expect(findCapacityConflicts([canoes], bookings)).toEqual([]);
  });
});

describe('findCapacityConflicts: pools', () => {
  it('keeps pools apart: a full canoe pool does not count against the kilns, and only the kilns clash', () => {
    const kilns: InventoryPool = { id: 'kiln', quantity: 1 };
    const bookings = [
      booking('a', 2, 0, 60, 'canoe'),
      booking('k1', 1, 0, 60, 'kiln'),
      booking('k2', 1, 0, 60, 'kiln'),
    ];

    expect(findCapacityConflicts([canoes, kilns], bookings)).toEqual([
      { poolId: 'kiln', interval: span(0, 60), bookingIds: ['k1', 'k2'], usage: 2, capacity: 1 },
    ]);
  });

  it('reports one conflict per over-capacity span, in time order, for each pool', () => {
    const bookings = [booking('a', 1, 0, 30), booking('b', 1, 0, 30), booking('c', 1, 0, 30), booking('d', 3, 60, 90)];

    expect(findCapacityConflicts([canoes], bookings).map(c => c.interval)).toEqual([span(0, 30), span(60, 90)]);
  });
});

describe('peakUsage', () => {
  it('is zero for a pool with no bookings', () => {
    expect(peakUsage('canoe', [])).toBe(0);
  });

  it('is the highest concurrent quantity, ignoring other pools', () => {
    const bookings = [booking('a', 1, 0, 60), booking('b', 2, 30, 90), booking('k', 5, 30, 90, 'kiln')];

    expect(peakUsage('canoe', bookings)).toBe(3);
  });
});

/** A tiny deterministic PRNG (mulberry32). The same seed always gives the same cases. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(next: () => number, min: number, max: number): number {
  return min + Math.floor(next() * (max - min + 1));
}

const WINDOW_MINUTES = 240;
const CASES = 500;

function randomCase(seed: number): { pools: InventoryPool[]; bookings: PoolBooking[] } {
  const next = mulberry32(seed);
  const poolCount = randomInt(next, 1, 3);
  const pools = Array.from({ length: poolCount }, (_, i) => ({ id: `pool-${i}`, quantity: randomInt(next, 1, 6) }));
  const count = randomInt(next, 0, 25);
  const bookings = Array.from({ length: count }, (_, i) => {
    const from = randomInt(next, 0, 180);
    const duration = randomInt(next, 1, 60);

    return {
      id: `b-${i}`,
      poolId: `pool-${randomInt(next, 0, poolCount - 1)}`,
      quantity: randomInt(next, 1, 4),
      interval: { start: minute(from), end: minute(from + duration) },
    };
  });

  return { pools, bookings };
}

/**
 * Brute force: test every minute. The bookings are on a whole-minute grid, so the usage is constant between minute marks and sampling
 * each mark finds every over-capacity moment.
 */
function bruteActive(bookings: readonly PoolBooking[], poolId: string, at: number): PoolBooking[] {
  return bookings.filter(b => b.poolId === poolId && b.interval.start <= at && at < b.interval.end);
}

describe('findCapacityConflicts: completeness against brute force', () => {
  it(`has zero misses across ${CASES} seeded random case sets`, () => {
    const misses: string[] = [];
    let overMinutes = 0;

    for (let seed = 1; seed <= CASES; seed += 1) {
      const { pools, bookings } = randomCase(seed);
      const conflicts = findCapacityConflicts(pools, bookings);

      for (const pool of pools) {
        const mine = conflicts.filter(c => c.poolId === pool.id);

        for (let m = 0; m < WINDOW_MINUTES; m += 1) {
          const at = minute(m);
          const active = bruteActive(bookings, pool.id, at);
          const usage = active.reduce((sum, b) => sum + b.quantity, 0);
          const covering = mine.find(c => c.interval.start <= at && at < c.interval.end);

          if (usage > pool.quantity) {
            overMinutes += 1;

            if (covering === undefined) {
              misses.push(
                `seed ${seed} pool ${pool.id} minute ${m}: usage ${usage} over ${pool.quantity}, not reported`,
              );
            } else if (!active.every(b => covering.bookingIds.includes(b.id))) {
              misses.push(`seed ${seed} pool ${pool.id} minute ${m}: an active booking is missing from the conflict`);
            }
          } else if (covering !== undefined) {
            misses.push(
              `seed ${seed} pool ${pool.id} minute ${m}: reported but usage ${usage} is within ${pool.quantity}`,
            );
          }
        }
      }
    }

    expect(overMinutes).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  });
});
