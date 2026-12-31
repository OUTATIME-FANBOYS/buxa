import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';

/*
 * Project invites to outside people (migration 0019; issue #475). The invite links the new login to a person (people.user_id) and adds
 * the project membership. It must work only in the camp the invite was sent from. These run as the app role through withOrg, so row-level
 * security and the accept function's checks both apply.
 */

const url = process.env.DATABASE_URL;

const hash = (token: string) => createHash('sha256').update(token, 'utf8').digest();

describe.skipIf(!url)('project invites: person and login link, camp isolation (migration 0019)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(6).toString('hex');
  let campA = '';
  let campB = '';
  let creator = '';
  let staffOther = '';
  let invitee = '';
  let inviteeInOtherCamp = '';
  let boardId = '';
  let personId = '';
  const token = randomBytes(32).toString('base64url');
  const expiredToken = randomBytes(32).toString('base64url');
  const email = `jordan-${tag}@example.test`;

  beforeAll(async () => {
    await migrate(pool);
    campA = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Invite A', $1, 'Australia/Sydney') RETURNING id`,
        [`invite-a-${tag}`],
      )
    ).rows[0].id;
    campB = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Invite B', $1, 'Australia/Sydney') RETURNING id`,
        [`invite-b-${tag}`],
      )
    ).rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'inv-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 4) n RETURNING id`,
      [tag],
    );
    [creator, staffOther, inviteeInOtherCamp] = users.rows.map(r => r.id);
    invitee = (
      await pool.query<{ id: string }>(`INSERT INTO users (email, name) VALUES ($1, 'Jordan') RETURNING id`, [email])
    ).rows[0].id;

    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'staff'), ($4, $5, 'staff')`,
      [campA, creator, staffOther, campB, inviteeInOtherCamp],
    );

    boardId = randomUUID();
    await withOrg(pool, creator, campA, async db => {
      await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Invite board', $3)`, [
        boardId,
        campA,
        creator,
      ]);
      await db.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
        [campA, boardId, creator],
      );
      const person = await db.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, email, phone, date_of_birth)
         VALUES ($1, 'Jordan', 'Lee', $2, '0400000000', '1990-04-02') RETURNING id`,
        [campA, email],
      );
      personId = person.rows[0].id;
      await db.query(
        `INSERT INTO project_invites (org_id, project_id, person_id, email, token_hash, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [campA, boardId, personId, email, hash(token), creator],
      );
      await db.query(
        `INSERT INTO project_invites (org_id, project_id, person_id, email, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() - interval '1 day')`,
        [campA, boardId, personId, email, hash(expiredToken), creator],
      );
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  it('a staff member who is not the creator cannot send a project invite (row-level security)', async () => {
    await expect(
      withOrg(pool, staffOther, campA, db =>
        db.query(
          `INSERT INTO project_invites (org_id, project_id, person_id, email, token_hash, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            campA,
            boardId,
            personId,
            `other-${tag}@example.test`,
            hash(randomBytes(32).toString('base64url')),
            staffOther,
          ],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('accepting in camp A links the login to the person and adds the project membership', async () => {
    const accepted = await withOrg(pool, invitee, null, db =>
      db.query<{ org_id: string; project_id: string }>(
        'SELECT accepted_org_id AS org_id, accepted_board_id AS project_id FROM buxa_accept_project_invite($1)',
        [hash(token)],
      ),
    );
    expect(accepted.rows).toEqual([{ org_id: campA, project_id: boardId }]);

    const person = await pool.query<{ user_id: string | null }>('SELECT user_id FROM people WHERE id = $1', [personId]);
    expect(person.rows[0].user_id).toBe(invitee);
    const membership = await pool.query(`SELECT role FROM project_members WHERE project_id = $1 AND person_id = $2`, [
      boardId,
      invitee,
    ]);
    expect(membership.rowCount).toBe(1);
    const camp = await pool.query<{ role: string }>(`SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2`, [
      campA,
      invitee,
    ]);
    expect(camp.rows[0].role).toBe('viewer');
  });

  it('an invite is single use: a second accept is refused', async () => {
    await expect(
      withOrg(pool, invitee, null, db => db.query('SELECT * FROM buxa_accept_project_invite($1)', [hash(token)])),
    ).rejects.toMatchObject({ constraint: 'invite_unusable' });
  });

  it('an expired invite is refused', async () => {
    await expect(
      withOrg(pool, invitee, null, db =>
        db.query('SELECT * FROM buxa_accept_project_invite($1)', [hash(expiredToken)]),
      ),
    ).rejects.toMatchObject({ constraint: 'invite_unusable' });
  });

  it('an invite from camp A cannot be accepted in a session that is in camp B', async () => {
    // A fresh invite, so that the refusal is for the camp and not for the invite already being used.
    const freshToken = randomBytes(32).toString('base64url');
    const freshEmail = `other-${tag}@example.test`;
    const freshPerson = await withOrg(pool, creator, campA, async db => {
      const row = await db.query<{ id: string }>(
        `INSERT INTO people (org_id, given_name, family_name, email, phone, date_of_birth)
         VALUES ($1, 'Other', 'Person', $2, '0400000001', '1991-01-01') RETURNING id`,
        [campA, freshEmail],
      );
      await db.query(
        `INSERT INTO project_invites (org_id, project_id, person_id, email, token_hash, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [campA, boardId, row.rows[0].id, freshEmail, hash(freshToken), creator],
      );

      return row.rows[0].id;
    });
    const intruder = (
      await pool.query<{ id: string }>(`INSERT INTO users (email, name) VALUES ($1, 'Intruder') RETURNING id`, [
        freshEmail,
      ])
    ).rows[0].id;
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'staff')`, [campB, intruder]);

    await expect(
      withOrg(pool, intruder, campB, db =>
        db.query('SELECT * FROM buxa_accept_project_invite($1)', [hash(freshToken)]),
      ),
    ).rejects.toMatchObject({ constraint: 'invite_wrong_camp' });

    const link = await pool.query<{ user_id: string | null }>('SELECT user_id FROM people WHERE id = $1', [
      freshPerson,
    ]);
    expect(link.rows[0].user_id).toBeNull();
    const membership = await pool.query(`SELECT 1 FROM project_members WHERE project_id = $1 AND person_id = $2`, [
      boardId,
      intruder,
    ]);
    expect(membership.rowCount).toBe(0);
  });

  it('a login with another email cannot accept the invite', async () => {
    const outsider = (
      await pool.query<{ id: string }>(`INSERT INTO users (email, name) VALUES ($1, 'Outsider') RETURNING id`, [
        `out-${tag}@example.test`,
      ])
    ).rows[0].id;
    const wrongEmailToken = randomBytes(32).toString('base64url');
    await withOrg(pool, creator, campA, db =>
      db.query(
        `INSERT INTO project_invites (org_id, project_id, person_id, email, token_hash, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [campA, boardId, personId, `someone-${tag}@example.test`, hash(wrongEmailToken), creator],
      ),
    );

    await expect(
      withOrg(pool, outsider, null, db =>
        db.query('SELECT * FROM buxa_accept_project_invite($1)', [hash(wrongEmailToken)]),
      ),
    ).rejects.toMatchObject({ constraint: 'invite_wrong_email' });
  });
});
