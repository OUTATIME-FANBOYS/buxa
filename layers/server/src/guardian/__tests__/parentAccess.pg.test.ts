import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { badgeContext, createBadgeCipher, type BadgeCipher } from '../../credentials/badgeCipher';
import {
  childBadgePayload,
  childCheckIns,
  childDetail,
  childMemberships,
  childRegistrations,
  childSchedule,
  guardedChildren,
  updateOwnContact,
  ownContact,
} from '../guardianPortal';

/*
 * The parent portal's household checks (docs/specs/parent-portal.md, "Tests"). One camp holds two families. Guardian A is linked to
 * family A and guardian B to family B. Each read takes a child id; a guardian who changes it to a child of the other family must get
 * nothing back. The checks are in the database (row-level security and the SECURITY DEFINER functions), and these tests run the
 * service functions as the parent's login, so a change to either side fails here. Runs against the database in DATABASE_URL, and is
 * skipped without one.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('parent portal: household checks on every read and the contact write', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  const cipher: BadgeCipher = createBadgeCipher(() => Buffer.alloc(32, 9));
  let camp = '';
  let owner = '';
  let loginA = '';
  const signInA = `pa-${tag}-2@example.test`;
  let loginB = '';
  let loginNoLink = '';
  let guardianA = '';
  let guardianB = '';
  let childA = '';
  let childB = '';

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Parent access', $1, 'Australia/Sydney') RETURNING id`,
        [`parent-access-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'pa-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 4) n RETURNING id`,
      [tag],
    );
    [owner, loginA, loginB, loginNoLink] = users.rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [camp, owner]);

    await withOrg(pool, owner, camp, async db => {
      const person = async (given: string, family: string, phone: string, dob: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES (current_org(), $1, $2, $3, $4) RETURNING id`,
            [given, family, dob, phone],
          )
        ).rows[0].id;

      guardianA = await person('Ada', 'Alder', '+1 555 0201', '1984-02-02');
      childA = await person('Ami', 'Alder', '+1 555 0202', '2015-03-04');
      guardianB = await person('Ben', 'Birch', '+1 555 0301', '1983-03-03');
      childB = await person('Bea', 'Birch', '+1 555 0302', '2016-04-05');

      for (const [name, guardian, child] of [
        ['Alder family', guardianA, childA],
        ['Birch family', guardianB, childB],
      ] as const) {
        const household = (
          await db.query<{ id: string }>(
            `INSERT INTO households (org_id, name) VALUES (current_org(), $1) RETURNING id`,
            [name],
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian) VALUES
             (current_org(), $1, $2, 'Parent', true), (current_org(), $1, $3, 'Child', false)`,
          [household, guardian, child],
        );
      }

      // Family B's child has a membership, a check-in, a badge, a registration and an enrolled class. Family A's child has none of
      // them, so the checks below are not passed by an empty table.
      await db.query(
        `INSERT INTO memberships (org_id, person_id, plan, starts_on, ends_on) VALUES (current_org(), $1, 'Season pass', '2027-07-01', '2027-08-31')`,
        [childB],
      );
      await db.query(
        `INSERT INTO check_ins (org_id, person_id, checked_in_at, method) VALUES (current_org(), $1, '2027-07-10T09:00:00Z', 'qr')`,
        [childB],
      );
      const sealed = cipher.seal(`token-${tag}-b`, badgeContext(camp, childB));
      await db.query(
        `INSERT INTO credentials (org_id, person_id, token_hash, token_ciphertext, token_iv, token_auth_tag)
         VALUES (current_org(), $1, $2, $3, $4, $5)`,
        [childB, randomBytes(32), sealed.ciphertext, sealed.iv, sealed.authTag],
      );
      const form = (
        await db.query<{ id: string }>(
          `INSERT INTO registration_forms (org_id, name, draft_name) VALUES (current_org(), 'Summer form', 'Summer form') RETURNING id`,
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO registration_form_versions (org_id, form_id, version, fields) VALUES (current_org(), $1, 1, '[]'::jsonb)`,
        [form],
      );
      const registration = (
        await db.query<{ id: string }>(
          `INSERT INTO registrations (org_id, form_id, form_version, answers) VALUES (current_org(), $1, 1, '{}'::jsonb) RETURNING id`,
          [form],
        )
      ).rows[0].id;
      const session = (
        await db.query<{ id: string }>(
          `INSERT INTO sessions (org_id, name) VALUES (current_org(), 'Summer 2027') RETURNING id`,
        )
      ).rows[0].id;
      const klass = (
        await db.query<{ id: string }>(
          `INSERT INTO classes (org_id, session_id, name, location, capacity, weekdays, series_starts_at, series_ends_at)
           VALUES (current_org(), $1, 'Birch pottery', 'Studio 4', 10, ARRAY[1]::smallint[], '2027-07-05T00:00:00Z', '2027-07-09T00:00:00Z') RETURNING id`,
          [session],
        )
      ).rows[0].id;
      const meeting = (
        await db.query<{ id: string }>(
          `INSERT INTO class_days (org_id, session_id, class_id, starts_at, ends_at, location, capacity)
           VALUES (current_org(), $1, $2, '2027-07-06T09:00:00Z', '2027-07-06T10:00:00Z', 'Studio 4', 10) RETURNING id`,
          [session, klass],
        )
      ).rows[0].id;
      const enrolment = (
        await db.query<{ id: string }>(
          `INSERT INTO enrolments (org_id, class_day_id, class_id, person_id, status) VALUES (current_org(), $1, $2, $3, 'enrolled') RETURNING id`,
          [meeting, klass, childB],
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO registration_classes (org_id, registration_id, class_id, class_day_id, person_id, enrolment_id) VALUES (current_org(), $1, $2, $3, $4, $5)`,
        [registration, klass, meeting, childB, enrolment],
      );
    });

    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [
      camp,
      loginA,
      guardianA,
      loginB,
      guardianB,
    ]);
  });

  afterAll(async () => {
    await pool.end();
  });

  // The guardian of family A, reading the other family's child, B, by its id.

  it('lists only the guardian’s own children in the camp', async () => {
    const children = await guardedChildren(pool, loginA, camp);

    expect(children.map(c => c.id)).toEqual([childA]);
  });

  it('shows the guardian their own child (positive control)', async () => {
    expect(await childDetail(pool, loginA, camp, childA)).toMatchObject({ id: childA, givenName: 'Ami' });
  });

  it('refuses another family’s child in the child detail read', async () => {
    expect(await childDetail(pool, loginA, camp, childB)).toBeNull();
  });

  it('refuses another family’s child in the membership read', async () => {
    expect(await childMemberships(pool, loginA, camp, childB)).toEqual([]);
  });

  it('refuses another family’s child in the registration read', async () => {
    expect(await childRegistrations(pool, loginA, camp, childB)).toEqual([]);
  });

  it('refuses another family’s child in the badge read', async () => {
    expect(await childBadgePayload(pool, cipher, loginA, camp, childB)).toBeNull();
  });

  it('refuses another family’s child in the check-in read, and never returns a method', async () => {
    expect(await childCheckIns(pool, loginA, camp, childB)).toEqual([]);
    expect(await childCheckIns(pool, loginB, camp, childB)).toEqual([
      { checkedInAt: '2027-07-10T09:00:00.000Z', checkedOutAt: null },
    ]);
  });

  it('refuses another family’s child in the schedule read', async () => {
    expect(await childSchedule(pool, loginA, camp, childB)).toEqual([]);
    expect(await childSchedule(pool, loginB, camp, childB)).toHaveLength(1);
  });

  it('shows a login with no guardian link no children at all', async () => {
    expect(await guardedChildren(pool, loginNoLink, camp)).toEqual([]);
    expect(await childDetail(pool, loginNoLink, camp, childA)).toBeNull();
  });

  // The contact write. It takes no person id, so the only person it can change is the guardian's own.

  it('updates the signed-in guardian’s own phone and email, and no other family’s', async () => {
    // Another address is refused and changes nothing; the sign-in address is accepted.
    expect(await updateOwnContact(pool, loginA, camp, { phone: '+1 555 0999', email: 'other@example.test' })).toBe(
      false,
    );
    expect(await updateOwnContact(pool, loginA, camp, { phone: '+1 555 0999', email: signInA })).toBe(true);

    const rows = await pool.query<{ id: string; phone: string; email: string | null }>(
      `SELECT id, phone, email FROM people WHERE org_id = $1 AND id = ANY($2::uuid[]) ORDER BY given_name`,
      [camp, [guardianA, guardianB]],
    );
    const byId = new Map(rows.rows.map(r => [r.id, r]));
    expect(byId.get(guardianA)).toMatchObject({ phone: '+1 555 0999', email: signInA });
    expect(byId.get(guardianB)).toMatchObject({ phone: '+1 555 0301', email: null });
  });

  it('reads the signed-in guardian’s own saved contact details only', async () => {
    expect(await ownContact(pool, loginA, camp)).toEqual({ phone: '+1 555 0999', email: signInA });
    expect(await ownContact(pool, loginB, camp)).toEqual({ phone: '+1 555 0301', email: null });
    expect(await ownContact(pool, loginNoLink, camp)).toBeNull();
  });

  it('refuses a contact update from a login with no guardian link', async () => {
    await expect(updateOwnContact(pool, loginNoLink, camp, { phone: '+1 555 0000', email: null })).rejects.toThrow();
  });
});
