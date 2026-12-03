import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { pgSchedulingFixture } from './pgSchedulingFixture';

const url = process.env.DATABASE_URL;
const REPETITIONS = 20;

// Two bookings of one pool, sent at the same moment, that together need more units than the pool holds. The pool row lock in
// PgSchedulingRepository.createBookingChecked must let exactly one of them in, every time.
describe.skipIf(!url)('scheduling pool lock under parallel bookings', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  it(`saves exactly one of two parallel over-capacity bookings, in all ${REPETITIONS} repetitions`, async () => {
    for (let repetition = 0; repetition < REPETITIONS; repetition += 1) {
      const fx = await pgSchedulingFixture(pool);
      try {
        const canoes = await fx.service.createPool(fx.owner, { name: 'Canoes', units: 3 });
        const attempt = (startsAt: string, endsAt: string) =>
          fx.service.createBooking(fx.owner, { poolId: canoes.id, quantity: 2, startsAt, endsAt });

        const [first, second] = await Promise.all([
          attempt('2027-07-05T09:00:00+10:00', '2027-07-05T11:00:00+10:00'),
          attempt('2027-07-05T10:00:00+10:00', '2027-07-05T12:00:00+10:00'),
        ]);

        const outcomes = [first, second];
        expect(outcomes.filter(outcome => outcome.ok)).toHaveLength(1);
        expect(outcomes.filter(outcome => !outcome.ok && outcome.failure.reason === 'over-capacity')).toHaveLength(1);
        const saved = await fx.service.listBookings(fx.owner, {
          poolId: canoes.id,
          from: '2027-07-05T00:00:00+10:00',
          to: '2027-07-06T00:00:00+10:00',
        });
        expect(saved).toHaveLength(1);
      } finally {
        await fx.close();
      }
    }
  }, 120_000);
});
