import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor, Role } from '@buxa/domain';
import type { CustomField } from '@buxa/contracts';
import { PgRegistrationRepository } from './PgRegistrationRepository';
import { createRegistrationService } from './RegistrationService';
import { createRegistrationFixture, pgPeopleService } from './__tests__/registrationFixture';
import { PgAccessLog } from '../shared/audit/accessLog';
import { badgeContext, createBadgeCipher, gateLinkContext, parseBadgeKey } from '../credentials/badgeCipher';
import { createDataCipher, dataCipher, DataKeyError, DataOpenError } from '../shared/crypto/envelope';
import { parseKeyring } from '../shared/crypto/keyring';
import { rotateKeys } from '../shared/crypto/rotateKeys';

const url = process.env.DATABASE_URL;
const PDF = new TextEncoder().encode('%PDF-1.4\n% SYNTHETIC-RECORD\n');
const FIELDS: CustomField[] = [
  { kind: 'document', key: 'immunization', label: 'Immunization record', required: true },
  { kind: 'text', key: 'allergy', label: 'Allergies', required: false },
];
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

describe.skipIf(!url)('documents, answers and the access log in Postgres', () => {
  const pool = new pg.Pool({ connectionString: url });
  const repo = new PgRegistrationRepository(pool);
  // Confirmation is not part of these tests, so no badge is ever issued.
  const service = createRegistrationService(
    repo,
    () => {
      throw new Error('no badges here');
    },
    pgPeopleService(pool),
  );
  const accessLog = new PgAccessLog(pool);

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function memberOf(orgId: string, role: Role): Promise<Actor> {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Sensitive test') RETURNING id`,
      [`sensitive-${randomBytes(6).toString('hex')}@reg.test`],
    );
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [orgId, rows[0].id, role]);

    return { userId: rows[0].id, orgId, role };
  }

  async function submitted() {
    const camp = await createRegistrationFixture(pool);
    const admin = camp.actor('admin');
    const form = await service.createForm(admin, { name: 'Term', sessionIds: [camp.sessionId], fields: FIELDS }, []);
    await service.publishForm(admin, form.id);
    const staff = await memberOf(camp.orgId, 'staff');
    const { registrationId } = await service.submit(
      staff,
      form.id,
      {
        formId: form.id,
        selections: [{ camperId: camp.children.ada, sessionId: camp.sessionId }],
        standard,
        custom: { allergy: 'SYNTHETIC-PEANUT' },
      },
      { immunization: { name: 'record.pdf', bytes: PDF } },
    );
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM registration_files WHERE registration_id = $1', [
      registrationId,
    ]);

    return { camp, staff, formId: form.id, registrationId, fileId: rows[0].id };
  }

  it('stores neither the answers nor the document in clear, and reads both back', async () => {
    const { staff, formId, registrationId, fileId } = await submitted();
    const { rows } = await pool.query<{ answers: string; sealed: Buffer; bytes: Buffer }>(
      `SELECT r.answers::text AS answers, r.answers_sealed AS sealed, f.bytes
         FROM registrations r JOIN registration_files f ON f.registration_id = r.id WHERE r.id = $1`,
      [registrationId],
    );
    expect(rows[0].answers).toContain(fileId);
    // Without the file id, which is random and can hold "555" by chance.
    expect(rows[0].answers.replace(fileId, '')).not.toMatch(/SYNTHETIC|Guardian Ada|555/);
    expect(rows[0].sealed.includes('SYNTHETIC')).toBe(false);
    expect(rows[0].bytes.includes('SYNTHETIC')).toBe(false);

    const [row] = await service.listSubmissions(staff, formId);
    expect(row.custom.allergy).toBe('SYNTHETIC-PEANUT');
    expect(row.standard.guardianName).toMatch(/^Guardian Ada/);
    expect((await service.downloadDocument(staff, fileId)).bytes).toEqual(Buffer.from(PDF));

    // The review function updates the document reference, which stays readable to it.
    await service.reviewDocument(staff, fileId, 'accepted');
    const [after] = await service.listSubmissions(staff, formId);
    expect(after.custom.immunization).toEqual({ fileId, status: 'accepted' });
  });

  it('does not open a value moved to another row', async () => {
    const one = await submitted();
    const two = await submitted();
    await pool.query(
      `UPDATE registrations SET answers_sealed = (SELECT answers_sealed FROM registrations WHERE id = $2) WHERE id = $1`,
      [one.registrationId, two.registrationId],
    );
    await pool.query(
      `UPDATE registration_files SET bytes = (SELECT bytes FROM registration_files WHERE id = $2) WHERE id = $1`,
      [one.fileId, two.fileId],
    );
    await expect(service.listSubmissions(one.staff, one.formId)).rejects.toBeInstanceOf(DataOpenError);
    await expect(service.downloadDocument(one.staff, one.fileId)).rejects.toBeInstanceOf(DataOpenError);
  });

  it('refuses a document in clear, a mislabelled attachment and a name that does not match its type', async () => {
    const { camp, registrationId, formId } = await submitted();
    const insert = (name: string, bytes: Buffer) =>
      pool.query(
        `INSERT INTO registration_files (org_id, registration_id, field_key, name, content_type, size_bytes, bytes)
         VALUES ($1, $2, 'immunization', $3, 'application/pdf', $4, $5)`,
        [camp.orgId, registrationId, name, PDF.length, bytes],
      );
    const sealed = dataCipher.seal(PDF, 'any');
    await expect(insert('x.pdf', Buffer.from(PDF))).rejects.toThrow(/registration_files_sealed/);
    await expect(insert('x.html', sealed)).rejects.toThrow(/name_matches_type/);
    await expect(insert('x\u202E.pdf', sealed)).rejects.toThrow(/name_matches_type/);
    await expect(
      pool.query(
        `INSERT INTO registration_form_files (org_id, form_id, name, content_type, size_bytes, bytes)
         VALUES ($1, $2, 'x.pdf', 'application/pdf', 6, '<html>')`,
        [camp.orgId, formId],
      ),
    ).rejects.toThrow(/content_matches/);
  });

  it('shows a guardian the documents only when every child on the registration is theirs', async () => {
    const { camp, registrationId } = await submitted();
    const login = (await memberOf(camp.orgId, 'viewer')).userId;
    await pool.query('DELETE FROM org_members WHERE org_id = $1 AND user_id = $2', [camp.orgId, login]);
    const person = async (dob: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone)
           VALUES ($1, 'G', 'Guardian', $2, '+1 555 0100') RETURNING id`,
          [camp.orgId, dob],
        )
      ).rows[0].id;
    const guardian = await person('1980-01-01');
    // The household the guardian joins is Ada's own.
    const household = (
      await pool.query<{ household_id: string }>(
        'SELECT household_id FROM household_members WHERE org_id = $1 AND person_id = $2',
        [camp.orgId, camp.children.ada],
      )
    ).rows[0].household_id;
    await pool.query(
      `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian)
       VALUES ($1, $2, $3, 'parent', true)`,
      [camp.orgId, household, guardian],
    );
    await pool.query('INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)', [
      camp.orgId,
      login,
      guardian,
    ]);
    const visible = () =>
      withOrg(pool, login, camp.orgId, async db => {
        const { rows } = await db.query('SELECT id FROM registration_files WHERE registration_id = $1', [
          registrationId,
        ]);

        return rows.length;
      });
    expect(await visible()).toBe(1);

    // A child of another household joins the same registration.
    const stranger = await person('2015-01-01');
    await pool.query(
      `WITH place AS (SELECT * FROM registration_classes WHERE registration_id = $1 LIMIT 1),
            enrolled AS (
              INSERT INTO enrolments (org_id, class_id, class_day_id, person_id, status)
              SELECT org_id, class_id, class_day_id, $2, 'waitlisted' FROM place
              RETURNING id)
       INSERT INTO registration_classes (org_id, registration_id, class_id, class_day_id, person_id, enrolment_id)
       SELECT place.org_id, place.registration_id, place.class_id, place.class_day_id, $2, enrolled.id
         FROM place, enrolled`,
      [registrationId, stranger],
    );
    expect(await visible()).toBe(0);
  });

  it('records ids with the database’s actor and time, for the owner only, and keeps every entry', async () => {
    const { camp, staff, fileId } = await submitted();
    const before = Date.now() - 60_000;
    await accessLog.record(staff, { action: 'download', subject: 'registration_file', ids: [fileId] });
    const owner = await memberOf(camp.orgId, 'owner');
    const read = (actor: Actor) =>
      withOrg(pool, actor.userId, actor.orgId, async db => (await db.query('SELECT * FROM access_log')).rows);
    const rows = await read(owner);
    expect(rows).toEqual([
      expect.objectContaining({ actor_id: staff.userId, action: 'download', subject_ids: [fileId] }),
    ]);
    expect((rows[0] as { at: Date }).at.getTime()).toBeGreaterThan(before);
    expect(await read(staff)).toEqual([]);
    expect(await read(await memberOf(camp.orgId, 'admin'))).toEqual([]);

    const asStaff = (sql: string) => withOrg(pool, staff.userId, staff.orgId, db => db.query(sql));
    await expect(
      asStaff(
        `INSERT INTO access_log (org_id, actor_id, action, subject) VALUES (current_org(), '${owner.userId}', 'view', 'person')`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(pool.query('UPDATE access_log SET actor_id = $1', [owner.userId])).rejects.toThrow(/append-only/);
    await expect(pool.query('DELETE FROM access_log')).rejects.toThrow(/append-only/);
    // Not a member of the camp: nothing is written.
    const other = await createRegistrationFixture(pool);
    await expect(
      accessLog.record(
        { userId: other.actor('admin').userId, orgId: camp.orgId },
        { action: 'view', subject: 'person', ids: [fileId] },
      ),
    ).rejects.toThrow(/Not a member/);
  });

  it('moves documents, answers and tokens onto a new key version', async () => {
    const { camp, fileId } = await submitted();
    const keyOf = (fill: number) => Buffer.alloc(32, fill).toString('base64');
    const data = (value: string) =>
      createDataCipher(() => parseKeyring('DATA_ENCRYPTION_KEY', value, m => new DataKeyError(m)));
    const badge = (value: string) => createBadgeCipher(() => parseBadgeKey(value));
    const oldBadge = badge(keyOf(8));
    const token = oldBadge.seal('synthetic-badge-token', badgeContext(camp.orgId, camp.children.ada));
    await pool.query(
      `INSERT INTO credentials (org_id, person_id, token_hash, token_ciphertext, token_iv, token_auth_tag)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [camp.orgId, camp.children.ada, randomBytes(32), token.ciphertext, token.iv, token.authTag],
    );
    const link = oldBadge.seal('synthetic-link-token', gateLinkContext(camp.orgId));
    await pool.query(
      `INSERT INTO camp_gates (org_id, token_hash, token_ciphertext, token_iv, token_auth_tag) VALUES ($1, $2, $3, $4, $5)`,
      [camp.orgId, randomBytes(32), link.ciphertext, link.iv, link.authTag],
    );

    // The key the other tests in this file use is version 1. Rotation runs on one camp's rows only here: the rest of the
    // database belongs to other tests, which keep their keys.
    const current = Buffer.alloc(32, 5).toString('base64');
    const ciphers = { data: data(`2:${keyOf(6)},1:${current}`), badge: badge(`2:${keyOf(9)},1:${keyOf(8)}`) };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const table of ['registrations', 'registration_files', 'credentials', 'camp_gates', 'kiosk_links']) {
        await client.query(
          `CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM public.${table} WHERE org_id = '${camp.orgId}'`,
        );
      }
      const done = await rotateKeys(client, ciphers);
      expect(done).toEqual({ registrations: 1, documents: 1, tokens: 2 });
      expect(await rotateKeys(client, ciphers)).toEqual({ registrations: 0, documents: 0, tokens: 0 });
      const { rows } = await client.query<{ bytes: Buffer }>('SELECT bytes FROM registration_files WHERE id = $1', [
        fileId,
      ]);
      expect(data(`2:${keyOf(6)}`).open(rows[0].bytes, `registration_files|${camp.orgId}|${fileId}`)).toEqual(
        Buffer.from(PDF),
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
