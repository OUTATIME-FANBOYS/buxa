import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { PgRegistrationRepository } from './PgRegistrationRepository';
import { createRegistrationService } from './RegistrationService';
import { createRegistrationFixture, pgPeopleService, type RegistrationFixture } from './__tests__/registrationFixture';
import { createCredentialService } from '../credentials/createCredentialService';
import { createBadgeCipher, parseBadgeKey } from '../credentials/badgeCipher';
import { PgPeopleRepository } from '../people/PgPeopleRepository';
import { PgMembershipRepository } from '../memberships/PgMembershipRepository';
import { PgAttendanceRepository } from '../attendance/PgAttendanceRepository';
import { PgOrgRepository } from '../orgs/PgOrgRepository';

/** A fixed test key (32 bytes, base64). Never a real key. */
const TEST_KEY = Buffer.alloc(32, 4).toString('base64');

const url = process.env.DATABASE_URL;

const standard = {
  camperFirstName: '',
  camperLastName: '',
  camperBirthDate: '',
  guardianName: 'Byron Lovelace',
  guardianDateOfBirth: '1985-06-15',
  guardianPhone: '555-0100',
  emergencyContactName: 'Mary Somerville',
  emergencyContactPhone: '555-0111',
};

// A session discount in Postgres (issue #459): a purchase made on the until day (inclusive) is quoted the discounted price, a purchase
// the day after is quoted the full price, and the purchase row keeps what was quoted. The session starts 2027-07-10 in the fixture, so
// the until day is 2027-07-09, which is on or before the start.
describe.skipIf(!url)('session discount in Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgRegistrationRepository(pool);
  const people = pgPeopleService(pool);
  // The service at a fixed instant. Noon UTC keeps the camp's day the same in every zone the fixture can use.
  const serviceAt = (instant: string) =>
    createRegistrationService(
      repo,
      credentials =>
        createCredentialService({
          credentials,
          people: new PgPeopleRepository(pool),
          memberships: new PgMembershipRepository(pool),
          attendance: new PgAttendanceRepository(pool),
          orgs: new PgOrgRepository(pool),
          clock: () => new Date(instant),
          cipher: createBadgeCipher(() => parseBadgeKey(TEST_KEY)),
        }),
      people,
      () => new Date(instant),
    );
  const camps: RegistrationFixture[] = [];
  let camp: RegistrationFixture;

  beforeAll(async () => {
    await migrate(pool);
  });

  beforeEach(async () => {
    camp = await createRegistrationFixture(pool);
    camps.push(camp);
    // 450.00 USD with 10% off until and including 9 July 2027.
    await pool.query(
      `UPDATE sessions SET price_minor = $2, price_currency = $3, discount_type = $4, discount_value = $5,
              discount_until = $6 WHERE id = $1`,
      [camp.sessionId, 45000, 'USD', 'percentage', 10, '2027-07-09'],
    );
  });

  afterAll(async () => {
    for (const c of camps) {
      await pool.query('DELETE FROM orgs WHERE id = $1', [c.orgId]).catch(() => {});
      await pool.query('DELETE FROM users WHERE id = $1', [c.userId]).catch(() => {});
    }
    await pool.end();
  });

  const staff = () => camp.actor('staff');
  const admin = () => camp.actor('admin');

  async function publishForm() {
    const service = serviceAt('2027-07-01T12:00:00.000Z');
    const form = await service.createForm(admin(), {
      name: 'Winter 2027',
      sessionIds: [camp.sessionId],
      fields: [{ kind: 'yes_no' as const, key: 'photos', label: 'Photo consent', required: true }],
    });
    await service.publishForm(admin(), form.id);

    return form.id;
  }

  const submission = (formId: string) => ({
    formId,
    selections: [{ camperId: camp.children.ada, sessionId: camp.sessionId }],
    standard,
    custom: { photos: 'yes' },
  });

  const purchaseOf = (registrationId: string) =>
    withOrg(pool, camp.userId, camp.orgId, db =>
      db.query<{ price_minor: number; price_currency: string; list_price_minor: number; discount_applied: boolean }>(
        `SELECT price_minor, price_currency, list_price_minor, discount_applied
           FROM session_purchases WHERE registration_id = $1`,
        [registrationId],
      ),
    );

  it('a purchase made on the until day gets the discount, and is recorded as quoted', async () => {
    const formId = await publishForm();
    const service = serviceAt('2027-07-09T12:00:00.000Z');
    const { registrationId } = await service.submit(staff(), formId, submission(formId));

    const { rows } = await purchaseOf(registrationId);
    expect(rows).toEqual([
      { price_minor: 40500, price_currency: 'USD', list_price_minor: 45000, discount_applied: true },
    ]);
  });

  it('a purchase made the day after the until day gets the full price', async () => {
    const formId = await publishForm();
    const service = serviceAt('2027-07-10T08:00:00.000Z');
    const { registrationId } = await service.submit(staff(), formId, submission(formId));

    const { rows } = await purchaseOf(registrationId);
    expect(rows).toEqual([
      { price_minor: 45000, price_currency: 'USD', list_price_minor: 45000, discount_applied: false },
    ]);
  });

  it('the database refuses a discount that is out of range, with nothing to fall back on', async () => {
    await expect(
      pool.query('UPDATE sessions SET discount_value = $2 WHERE id = $1', [camp.sessionId, 100]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query('UPDATE sessions SET discount_value = $2, discount_type = $3 WHERE id = $1', [
        camp.sessionId,
        45000,
        'amount',
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query('UPDATE sessions SET discount_until = $2 WHERE id = $1', [camp.sessionId, '2027-07-11']),
    ).rejects.toMatchObject({ code: '23514' });
  });
});
