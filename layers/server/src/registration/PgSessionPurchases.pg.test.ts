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
import { systemClock } from '../shared/clock';

/** A fixed test key (32 bytes, base64). Never a real key. */
const TEST_KEY = Buffer.alloc(32, 3).toString('base64');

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

// Session purchases in Postgres (issue #459): a child buys a session once, the price is a snapshot on the purchase, a withdrawn
// registration frees the purchase, and the unique index holds even when the service check is bypassed.
describe.skipIf(!url)('session purchases in Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgRegistrationRepository(pool);
  const service = createRegistrationService(
    repo,
    credentials =>
      createCredentialService({
        credentials,
        people: new PgPeopleRepository(pool),
        memberships: new PgMembershipRepository(pool),
        attendance: new PgAttendanceRepository(pool),
        orgs: new PgOrgRepository(pool),
        clock: systemClock,
        cipher: createBadgeCipher(() => parseBadgeKey(TEST_KEY)),
      }),
    pgPeopleService(pool),
  );
  // Each test has its own camp, so one test's purchase never decides another's.
  const camps: RegistrationFixture[] = [];
  let camp: RegistrationFixture;

  beforeAll(async () => {
    await migrate(pool);
  });

  beforeEach(async () => {
    camp = await createRegistrationFixture(pool);
    camps.push(camp);
    await pool.query('UPDATE sessions SET price_minor = $2, price_currency = $3 WHERE id = $1', [
      camp.sessionId,
      45000,
      'USD',
    ]);
  });

  afterAll(async () => {
    for (const c of camps) {
      await pool.query('DELETE FROM orgs WHERE id = $1', [c.orgId]).catch(() => {});
      await pool.query('DELETE FROM users WHERE id = $1', [c.userId]).catch(() => {});
    }
    await pool.end();
  });

  const admin = () => camp.actor('admin');
  const staff = () => camp.actor('staff');

  async function publishForm() {
    const form = await service.createForm(admin(), {
      name: 'Winter 2027',
      sessionIds: [camp.sessionId],
      fields: [{ kind: 'yes_no' as const, key: 'photos', label: 'Photo consent', required: true }],
    });
    await service.publishForm(admin(), form.id);

    return form.id;
  }

  const submission = (formId: string, sessionId: string) => ({
    formId,
    selections: [{ camperId: camp.children.ada, sessionId }],
    standard,
    custom: { photos: 'yes' },
  });

  it('records one purchase at the session price, and refuses a second purchase of the session', async () => {
    const formId = await publishForm();
    const registrationId = (await service.submit(staff(), formId, submission(formId, camp.sessionId))).registrationId;

    const purchases = await withOrg(pool, camp.userId, camp.orgId, db =>
      db.query<{ price_minor: number; price_currency: string }>(
        'SELECT price_minor, price_currency FROM session_purchases WHERE registration_id = $1',
        [registrationId],
      ),
    );
    expect(purchases.rows).toEqual([{ price_minor: 45000, price_currency: 'USD' }]);

    await expect(service.submit(staff(), formId, submission(formId, camp.sessionId))).rejects.toMatchObject({
      reason: 'already_purchased',
    });
    expect(await service.listSubmissions(staff(), formId)).toHaveLength(1);
  });

  it('frees the purchase when the registration is withdrawn, and the child may buy the session again', async () => {
    const formId = await publishForm();
    const first = (await service.submit(staff(), formId, submission(formId, camp.sessionId))).registrationId;
    await service.withdraw(staff(), first);

    const again = (await service.submit(staff(), formId, submission(formId, camp.sessionId))).registrationId;
    expect(again).toEqual(expect.any(String));
  });

  it('the unique index refuses a second live purchase of the same session, whatever the service checked', async () => {
    const formId = await publishForm();
    const registrationId = (await service.submit(staff(), formId, submission(formId, camp.sessionId))).registrationId;

    await expect(
      pool.query(
        `INSERT INTO session_purchases (org_id, session_id, person_id, registration_id)
         VALUES ($1, $2, $3, $4)`,
        [camp.orgId, camp.sessionId, camp.children.ada, registrationId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });
});
