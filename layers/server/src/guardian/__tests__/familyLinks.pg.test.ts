import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor, Role } from '@buxa/domain';
import { hashInviteToken } from '../../invites/inviteToken';
import { PgOrgRepository } from '../../orgs/PgOrgRepository';
import { cancelFamilyLink, createFamilyLink, familyLinkState, unlinkFamilyLogin } from '../familyLinks';
import {
  acceptGuardianLink,
  childCheckIns,
  childDetail,
  guardedCamps,
  guardedChildren,
  previewGuardianLink,
} from '../guardianPortal';

/*
 * The family sign-in link (#642) and Team access's Family listing (#643), against the real database: who may make a link, that
 * one link reaches one household only and only once, and that Team access agrees with the portal. Skipped without DATABASE_URL.
 */

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('family sign-in links', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let camp = '';
  let users = 0;
  let families = 0;

  const newUser = async (email?: string): Promise<string> => {
    users += 1;
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Test') RETURNING id`,
      [email ?? `fl-${tag}-${users}@example.test`],
    );

    return rows[0].id;
  };

  const actors = {} as Record<Role, Actor>;

  const addPerson = async (given: string, born = '1990-01-01', email: string | null = null): Promise<string> =>
    withOrg(pool, actors.owner.userId, camp, async db => {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, email)
         VALUES (current_org(), $1, 'Test', $2, '+1 555 0100', $3) RETURNING id`,
        [given, born, email],
      );

      return rows[0].id;
    });

  /** A household of one guardian and, unless asked otherwise, one child. */
  const family = async (withChild = true) => {
    families += 1;
    const email = `guardian-${tag}-${families}@example.test`;
    const guardian = await addPerson('Guardian', '1985-01-01', email);
    const child = withChild ? await addPerson('Child', '2015-01-01') : '';
    await withOrg(pool, actors.owner.userId, camp, async db => {
      const household = await db.query<{ id: string }>(
        `INSERT INTO households (org_id, name) VALUES (current_org(), 'Test household') RETURNING id`,
      );
      await db.query(
        `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian)
         VALUES (current_org(), $1, $2, 'parent', true)`,
        [household.rows[0].id, guardian],
      );
      if (child) {
        await db.query(
          `INSERT INTO household_members (org_id, household_id, person_id, relationship, is_guardian)
           VALUES (current_org(), $1, $2, 'child', false)`,
          [household.rows[0].id, child],
        );
      }
    });

    return { guardian, child, email };
  };

  const auditOf = async (inviteId: string): Promise<string[]> => {
    const { rows } = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity = 'guardian_link_invite' AND entity_id = $1 ORDER BY id`,
      [inviteId],
    );

    return rows.map(r => r.action);
  };

  const pendingId = async (personId: string): Promise<string> => {
    const state = await familyLinkState(pool, actors.owner, personId);

    return state?.pending?.id ?? '';
  };

  beforeAll(async () => {
    await migrate(pool);
    const org = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Family links', $1, 'Australia/Sydney') RETURNING id`,
      [`family-links-${tag}`],
    );
    camp = org.rows[0].id;
    for (const role of ['owner', 'admin', 'staff', 'viewer'] as const) {
      const userId = await newUser();
      await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)`, [camp, userId, role]);
      actors[role] = { userId, orgId: camp, role };
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  it('lets only admins and owners create or cancel, in the app and in the database', async () => {
    const { guardian } = await family();
    await createFamilyLink(pool, actors.admin, guardian);
    const inviteId = await pendingId(guardian);

    for (const actor of [actors.staff, actors.viewer]) {
      await expect(createFamilyLink(pool, actor, guardian)).rejects.toMatchObject({ statusCode: 403 });
      await expect(cancelFamilyLink(pool, actor, inviteId)).rejects.toMatchObject({ statusCode: 403 });
      await expect(familyLinkState(pool, actor, guardian)).rejects.toMatchObject({ statusCode: 403 });
      // Past the app: row-level security refuses the insert, and hides the row from the update.
      await expect(
        withOrg(pool, actor.userId, camp, db =>
          db.query(`INSERT INTO guardian_link_invites (org_id, person_id, token_hash) VALUES ($1, $2, $3)`, [
            camp,
            guardian,
            randomBytes(32),
          ]),
        ),
      ).rejects.toThrow(/row-level security/);
      const updated = await withOrg(pool, actor.userId, camp, db =>
        db.query(`UPDATE guardian_link_invites SET cancelled_at = now() WHERE id = $1`, [inviteId]),
      );
      expect(updated.rowCount).toBe(0);
    }
    await expect(createFamilyLink(pool, { ...actors.owner, archived: true }, guardian)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('reaches only its own household, works once, stores a hash and is audited', async () => {
    const mine = await family();
    await family();
    const { token } = await createFamilyLink(pool, actors.owner, mine.guardian);
    const inviteId = await pendingId(mine.guardian);
    const stored = await pool.query<{ token_hash: Buffer }>(
      'SELECT token_hash FROM guardian_link_invites WHERE id = $1',
      [inviteId],
    );
    expect(stored.rows[0].token_hash.equals(hashInviteToken(token))).toBe(true);

    const parent = await newUser(mine.email);
    await expect(acceptGuardianLink(pool, parent, token)).resolves.toEqual({
      campId: camp,
      guardianPersonId: mine.guardian,
    });
    expect((await guardedChildren(pool, parent, camp)).map(c => c.id)).toEqual([mine.child]);

    await expect(acceptGuardianLink(pool, parent, token)).rejects.toThrow(/no longer valid/);
    await expect(acceptGuardianLink(pool, await newUser(), token)).rejects.toThrow(/no longer valid/);
    expect(await auditOf(inviteId)).toEqual(['guardian.link_create', 'guardian.link_accept']);
    await expect(createFamilyLink(pool, actors.owner, mine.guardian)).rejects.toMatchObject({ statusCode: 409 });
    await expect(cancelFamilyLink(pool, actors.owner, inviteId)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('shows a parent who also works at the camp only their own children', async () => {
    const mine = await family();
    const theirs = await family();
    for (const role of ['staff', 'viewer'] as const) {
      const login = actors[role].userId;
      await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)`, [
        camp,
        login,
        role === 'staff' ? mine.guardian : theirs.guardian,
      ]);
    }
    const login = actors.staff.userId;
    await pool.query(
      `INSERT INTO check_ins (org_id, person_id, checked_in_at, method) VALUES ($1, $2, now(), 'search')`,
      [camp, theirs.child],
    );

    expect((await guardedChildren(pool, login, camp)).map(c => c.id)).toEqual([mine.child]);
    expect(await childDetail(pool, login, camp, mine.child)).not.toBeNull();
    expect(await childDetail(pool, login, camp, theirs.child)).toBeNull();
    expect(await childCheckIns(pool, login, camp, theirs.child)).toEqual([]);
  });

  it('refuses a cancelled, replaced or expired link', async () => {
    const { guardian, email } = await family();
    const parent = await newUser(email);

    const first = await createFamilyLink(pool, actors.owner, guardian);
    const firstId = await pendingId(guardian);
    const second = await createFamilyLink(pool, actors.owner, guardian);
    await expect(acceptGuardianLink(pool, parent, first.token)).rejects.toThrow(/no longer valid/);
    expect(await auditOf(firstId)).toEqual(['guardian.link_create', 'guardian.link_cancel']);

    await cancelFamilyLink(pool, actors.owner, await pendingId(guardian));
    await expect(acceptGuardianLink(pool, parent, second.token)).rejects.toThrow(/no longer valid/);

    const third = await createFamilyLink(pool, actors.owner, guardian);
    await pool.query(
      `UPDATE guardian_link_invites SET expires_at = now() - interval '1 second' WHERE token_hash = $1`,
      [hashInviteToken(third.token)],
    );
    await expect(acceptGuardianLink(pool, parent, third.token)).rejects.toThrow(/no longer valid/);
    expect(await guardedCamps(pool, parent)).toEqual([]);
  });

  it('opens only for the guardian’s own email, and an admin can remove the sign-in at once', async () => {
    const mine = await family();
    const { token } = await createFamilyLink(pool, actors.owner, mine.guardian);
    const stranger = await newUser();
    await expect(previewGuardianLink(pool, stranger, token)).resolves.toMatchObject({ emailMatches: false });
    await expect(acceptGuardianLink(pool, stranger, token)).rejects.toThrow(/another email address/);
    expect(await guardedChildren(pool, stranger, camp)).toEqual([]);

    const parent = await newUser(mine.email);
    await expect(previewGuardianLink(pool, parent, token)).resolves.toMatchObject({ emailMatches: true });
    await acceptGuardianLink(pool, parent, token);
    for (const actor of [actors.staff, actors.viewer]) {
      await expect(unlinkFamilyLogin(pool, actor, mine.guardian)).rejects.toMatchObject({ statusCode: 403 });
      await expect(
        withOrg(pool, actor.userId, camp, db => db.query('SELECT buxa_unlink_guardian_login_v1($1)', [mine.guardian])),
      ).rejects.toThrow(/admin or the owner/);
    }
    await unlinkFamilyLogin(pool, actors.admin, mine.guardian);
    expect(await guardedChildren(pool, parent, camp)).toEqual([]);
    await expect(createFamilyLink(pool, actors.owner, mine.guardian)).resolves.toHaveProperty('token');
  });

  it('asks for an email address before making a link', async () => {
    const mine = await family();
    await pool.query('UPDATE people SET email = NULL WHERE id = $1', [mine.guardian]);
    await expect(createFamilyLink(pool, actors.owner, mine.guardian)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('needs a guardian with a child, both when the link is made and when it is used', async () => {
    const alone = await family(false);
    await expect(createFamilyLink(pool, actors.owner, alone.guardian)).rejects.toMatchObject({ statusCode: 400 });
    await expect(createFamilyLink(pool, actors.owner, await addPerson('Nobody'))).rejects.toMatchObject({
      statusCode: 400,
    });

    const { guardian } = await family();
    const { token } = await createFamilyLink(pool, actors.owner, guardian);
    await pool.query('UPDATE household_members SET is_guardian = false WHERE person_id = $1', [guardian]);
    await expect(acceptGuardianLink(pool, await newUser(), token)).rejects.toThrow(/no longer valid/);
  });

  it('Team access agrees with the portal switch for each thing that can be missing', async () => {
    const orgs = new PgOrgRepository(pool);
    const member = async (personId: string, signIn: boolean): Promise<string> => {
      const userId = await newUser();
      await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'viewer')`, [camp, userId]);
      await pool.query('UPDATE people SET user_id = $1 WHERE id = $2', [userId, personId]);
      if (signIn) {
        await pool.query('INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)', [
          camp,
          userId,
          personId,
        ]);
      }

      return userId;
    };
    const cases = [
      { userId: await member((await family()).guardian, true), missing: [] },
      { userId: await member((await family()).guardian, false), missing: ['sign-in'] },
      { userId: await member((await family(false)).guardian, true), missing: ['child'] },
      { userId: await member(await addPerson('Unmarked'), false), missing: ['sign-in', 'guardian-mark'] },
    ];

    const members = await orgs.listMembers(actors.owner.userId, camp);
    for (const { userId, missing } of cases) {
      expect(members.find(m => m.id === userId)?.familyMissing).toEqual(missing);
      expect((await guardedCamps(pool, userId)).length > 0).toBe(missing.length === 0);
    }
  });
});
