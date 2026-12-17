import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '@buxa/db';
import { editWaiverVersion, WaiverImmutableError } from '@buxa/domain';
import { currentWaiver, publishWaiverVersion, signCurrentWaiver, WaiverForbiddenError } from '../waivers';

/*
 * Waivers against a real database (migration 0032): publishing, signing, and the immutability the database enforces. Runs as the
 * restricted app role through the service, so row-level security applies. Skipped without DATABASE_URL.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('waivers: versioned, signed, immutable (migration 0032)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let owner = '';
  let staff = '';
  let guardianUser = '';
  let strangerUser = '';
  let guardianPerson = '';
  let childOfGuardian = '';
  let childOfStranger = '';
  let v1Id = '';
  let signatureId = '';
  let signedAt = '';

  const ownerActor = () => ({ userId: owner, orgId: camp, role: 'owner' as const });
  const staffActor = () => ({ userId: staff, orgId: camp, role: 'staff' as const });

  beforeAll(async () => {
    await migrate(pool);
    camp = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Waivers', $1, 'Australia/Sydney') RETURNING id`,
        [`waivers-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'wv-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 4) n RETURNING id`,
      [tag],
    );
    [owner, staff, guardianUser, strangerUser] = users.rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff')`, [
      camp,
      owner,
      staff,
    ]);

    const household = (
      await pool.query<{ id: string }>(
        `INSERT INTO households (org_id, name) VALUES ($1, 'Waiver household') RETURNING id`,
        [camp],
      )
    ).rows[0].id;
    const otherHousehold = (
      await pool.query<{ id: string }>(
        `INSERT INTO households (org_id, name) VALUES ($1, 'Other household') RETURNING id`,
        [camp],
      )
    ).rows[0].id;

    const person = async (given: string, family: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone) VALUES ($1, $2, $3, '2015-03-04', '+1 555 0100') RETURNING id`,
          [camp, given, family],
        )
      ).rows[0].id;
    guardianPerson = await person('Ada', 'Guardian');
    childOfGuardian = await person('Kid', 'One');
    const strangerPerson = await person('Sam', 'Stranger');
    childOfStranger = await person('Kid', 'Two');
    await pool.query(
      `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian, can_pickup) VALUES
         ($1, $2, $3, 'parent', true, true), ($1, $2, $4, 'child', false, false),
         ($1, $5, $6, 'parent', true, true), ($1, $5, $7, 'child', false, false)`,
      [camp, household, guardianPerson, childOfGuardian, otherHousehold, strangerPerson, childOfStranger],
    );
    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)`, [
      camp,
      guardianUser,
      guardianPerson,
    ]);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('a camp with no published waiver has no current version', async () => {
    expect(await currentWaiver(pool, guardianUser, camp)).toBeNull();
  });

  it('an admin publishes version 1, and a staff member cannot publish', async () => {
    const v1 = await publishWaiverVersion(pool, ownerActor(), { title: 'Camp waiver', body: 'Version one text' });
    v1Id = v1.id;
    expect(v1.version).toBe(1);
    expect(v1.immutable).toBe(true);

    await expect(
      publishWaiverVersion(pool, staffActor(), { title: 'Camp waiver', body: 'Staff edit' }),
    ).rejects.toBeInstanceOf(WaiverForbiddenError);
  });

  it('a guardian signs the current version for a child they guard, and the signature stores version, time and signer', async () => {
    const signature = await signCurrentWaiver(pool, guardianUser, camp, childOfGuardian);
    signatureId = (
      await pool.query<{ id: string }>(`SELECT id FROM waiver_signatures WHERE org_id = $1 AND camper_person_id = $2`, [
        camp,
        childOfGuardian,
      ])
    ).rows[0].id;
    signedAt = signature.signedAt;

    expect(signature).toMatchObject({
      waiverVersionId: v1Id,
      version: 1,
      camperPersonId: childOfGuardian,
      signerPersonId: guardianPerson,
      signerUserId: guardianUser,
      signerName: 'Ada Guardian',
    });
    expect(Number.isNaN(Date.parse(signedAt))).toBe(false);
  });

  it('a new version does not alter the earlier signature, which still names version 1', async () => {
    const v2 = await publishWaiverVersion(pool, ownerActor(), { title: 'Camp waiver', body: 'Version two text' });
    expect(v2.version).toBe(2);
    expect((await currentWaiver(pool, guardianUser, camp))?.version).toBe(2);

    const { rows } = await pool.query<{ waiver_version_id: string; signed_at: Date }>(
      `SELECT s.waiver_version_id, s.signed_at FROM waiver_signatures s WHERE s.id = $1`,
      [signatureId],
    );
    expect(rows[0].waiver_version_id).toBe(v1Id);
    expect(new Date(rows[0].signed_at).toISOString()).toBe(signedAt);

    // Signing now records version 2, and the first signature is unchanged.
    const later = await signCurrentWaiver(pool, guardianUser, camp, childOfGuardian);
    expect(later.version).toBe(2);
    expect(later.waiverVersionId).toBe(v2.id);
  });

  it('an edit to a stored version is refused in the database, and so are a delete and a truncate', async () => {
    await expect(pool.query(`UPDATE waiver_versions SET body = 'Edited' WHERE id = $1`, [v1Id])).rejects.toThrow(
      /immutable/,
    );
    await expect(pool.query(`DELETE FROM waiver_versions WHERE id = $1`, [v1Id])).rejects.toThrow(/immutable/);
    await expect(
      pool.query(`UPDATE waiver_signatures SET signer_name = 'Someone else' WHERE id = $1`, [signatureId]),
    ).rejects.toThrow(/immutable/);
    await expect(pool.query(`DELETE FROM waiver_signatures WHERE id = $1`, [signatureId])).rejects.toThrow(/immutable/);
    await expect(pool.query(`TRUNCATE waiver_signatures`)).rejects.toThrow(/immutable/);
  });

  it('the domain refuses an edit with the same error the database would give for a version', async () => {
    const v1 = (
      await pool.query<{ id: string; org_id: string; title: string; body: string; version: number; created_at: Date }>(
        `SELECT id, org_id, title, body, version, created_at FROM waiver_versions WHERE id = $1`,
        [v1Id],
      )
    ).rows[0];
    const stored = {
      id: v1.id,
      orgId: v1.org_id,
      title: v1.title,
      body: v1.body,
      version: v1.version,
      createdAt: new Date(v1.created_at).toISOString(),
      immutable: true as const,
    };
    expect(() => editWaiverVersion(stored)).toThrow(WaiverImmutableError);
  });

  it('a guardian cannot sign for a camper they do not guard, and a login with no link cannot sign at all', async () => {
    await expect(signCurrentWaiver(pool, guardianUser, camp, childOfStranger)).rejects.toThrow(/guard/);
    await expect(signCurrentWaiver(pool, strangerUser, camp, childOfGuardian)).rejects.toThrow(/guardian or adult/);
  });
});
