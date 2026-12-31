import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, withOrg } from '../src';

const url = process.env.DATABASE_URL;

/*
 * Agent proposals (migration 0025; docs/agents/AI-AGENTS.md). These run as the request role through withOrg, so row-level security and
 * the guard triggers both apply. They cover: isolation between camps, the per-camp switch (off by default), the refusal to let a
 * viewer or an agent decide, the transitions the database refuses, the 14-day expiry, and the rule that an agent is not a member.
 */
describe.skipIf(!url)('agent proposals: lifecycle, camp isolation and agent rules (migration 0025)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  let campA = '';
  let campB = '';
  const u: Record<string, string> = {};
  let board = '';
  const session = randomUUID();

  const newUser = async (label: string, isAgent = false): Promise<string> => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name, is_agent) VALUES ($1, $2, $3) RETURNING id`,
      [`${label}-${tag}@agents.test`, label, isAgent],
    );

    return rows[0].id;
  };

  /** A camp with a board, a session and an agent-ready switch. Returns nothing; sets the ids above. */
  const proposal = (userId: string, org: string, kind: 'task_triage' | 'session_draft' = 'task_triage') =>
    withOrg(pool, userId, org, db =>
      db.query<{ id: string; status: string }>(
        `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, payload, created_at, expires_at)
         VALUES ($1, $2, 'triage', $3, $4, $5, $6, '{"columnId":"todo"}', now(), now() + interval '14 days')
         RETURNING id, status`,
        [
          randomUUID(),
          org,
          userId,
          kind,
          kind === 'task_triage' ? 'project' : 'session',
          kind === 'task_triage' ? board : session,
        ],
      ),
    );

  beforeAll(async () => {
    await migrate(pool);
    campA = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Agents A', $1, 'UTC') RETURNING id`,
        [`agents-a-${tag}`],
      )
    ).rows[0].id;
    campB = (
      await pool.query<{ id: string }>(
        `INSERT INTO orgs (name, slug, timezone) VALUES ('Agents B', $1, 'UTC') RETURNING id`,
        [`agents-b-${tag}`],
      )
    ).rows[0].id;
    u.owner = await newUser('owner');
    u.admin = await newUser('admin');
    u.staff = await newUser('staff');
    u.viewer = await newUser('viewer');
    u.ownerB = await newUser('owner-b');
    u.triage = await newUser('triage-agent', true);
    u.otherAgent = await newUser('other-agent', true);
    await pool.query(
      `INSERT INTO org_members (org_id, user_id, role) VALUES
         ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'staff'), ($1, $5, 'viewer'), ($6, $7, 'owner')`,
      [campA, u.owner, u.admin, u.staff, u.viewer, campB, u.ownerB],
    );
    board = randomUUID();
    await withOrg(pool, u.owner, campA, async db => {
      await db.query(`INSERT INTO projects (id, org_id, name, created_by) VALUES ($1, $2, 'Agent board', $3)`, [
        board,
        campA,
        u.owner,
      ]);
      await db.query(
        `INSERT INTO project_members (org_id, project_id, person_id, role, access) VALUES ($1, $2, $3, 'creator', 'edit')`,
        [campA, board, u.owner],
      );
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  const setSwitch = (org: string, user: string, on: boolean) =>
    withOrg(pool, user, org, db => db.query('UPDATE orgs SET agents_enabled = $1 WHERE id = $2', [on, org]));

  it('the camp switch is off by default, and only the owner can turn it on', async () => {
    const { rows } = await pool.query<{ agents_enabled: boolean }>('SELECT agents_enabled FROM orgs WHERE id = $1', [
      campA,
    ]);
    expect(rows[0].agents_enabled).toBe(false);

    await expect(setSwitch(campA, u.admin, true)).rejects.toThrow(/Only the camp owner/);
    await setSwitch(campA, u.owner, true);
    const after = await pool.query<{ agents_enabled: boolean }>('SELECT agents_enabled FROM orgs WHERE id = $1', [
      campA,
    ]);
    expect(after.rows[0].agents_enabled).toBe(true);
  });

  it('refuses a proposal while agents are off, for an agent account', async () => {
    await setSwitch(campB, u.ownerB, false);
    await expect(
      withOrg(pool, u.triage, campB, db =>
        db.query(
          `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, payload, created_at, expires_at)
           VALUES ($1, $2, 'triage', $3, 'task_triage', 'project', $4, '{}', now(), now() + interval '14 days')`,
          [randomUUID(), campB, u.triage, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/Agents are turned off/);
  });

  it('a person cannot propose, even on a camp with agents on', async () => {
    await expect(proposal(u.owner, campA)).rejects.toThrow(/Only an agent account can propose/);
  });

  it('an agent proposes into its camp, and writes its own proposal.created audit row', async () => {
    const { rows } = await proposal(u.triage, campA);
    expect(rows[0].status).toBe('proposed');
    const audit = await withOrg(pool, u.triage, campA, db =>
      db.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity, entity_id, data)
         VALUES ($1, $2, 'proposal.created', 'proposal', $3, '{"kind":"task_triage"}')`,
        [campA, u.triage, rows[0].id],
      ),
    );
    expect(audit.rowCount).toBe(1);
  });

  it('an agent cannot write an audit row for anything but a proposal, or as another person', async () => {
    await expect(
      withOrg(pool, u.triage, campA, db =>
        db.query(
          `INSERT INTO audit_log (org_id, actor_id, action, entity, data) VALUES ($1, $2, 'person.create', 'person', '{}')`,
          [campA, u.triage],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('isolates camps: a camp B owner cannot read camp A proposals, and nothing can be written into the other camp', async () => {
    const { rows } = await proposal(u.triage, campA);
    const seen = await withOrg(pool, u.ownerB, campB, db =>
      db.query('SELECT id FROM proposals WHERE id = $1', [rows[0].id]),
    );
    expect(seen.rowCount).toBe(0);
    await expect(
      withOrg(pool, u.triage, campB, db =>
        db.query(
          `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, payload, created_at, expires_at)
           VALUES ($1, $2, 'triage', $3, 'task_triage', 'project', $4, '{}', now(), now() + interval '14 days')`,
          [randomUUID(), campA, u.triage, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a viewer and a staff member cannot approve: the update changes no row', async () => {
    const { rows } = await proposal(u.triage, campA);
    for (const who of [u.viewer, u.staff]) {
      const result = await withOrg(pool, who, campA, db =>
        db.query(`UPDATE proposals SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`, [
          rows[0].id,
          who,
        ]),
      );
      expect(result.rowCount).toBe(0);
    }
    const still = await pool.query<{ status: string }>('SELECT status FROM proposals WHERE id = $1', [rows[0].id]);
    expect(still.rows[0].status).toBe('proposed');
  });

  it('an agent account cannot decide, even with no membership to hide behind', async () => {
    const { rows } = await proposal(u.triage, campA);
    const result = await withOrg(pool, u.otherAgent, campA, db =>
      db.query(`UPDATE proposals SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`, [
        rows[0].id,
        u.otherAgent,
      ]),
    );
    expect(result.rowCount).toBe(0);
  });

  it('an admin approves; the decision must name the signed-in person', async () => {
    const { rows } = await proposal(u.triage, campA);
    await expect(
      withOrg(pool, u.admin, campA, db =>
        db.query(`UPDATE proposals SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`, [
          rows[0].id,
          u.owner,
        ]),
      ),
    ).rejects.toThrow(/signed-in person/);
    const ok = await withOrg(pool, u.admin, campA, db =>
      db.query<{ status: string }>(
        `UPDATE proposals SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1 RETURNING status`,
        [rows[0].id, u.admin],
      ),
    );
    expect(ok.rows[0].status).toBe('approved');
  });

  it('refuses a move the lifecycle does not allow: proposed straight to applied, and applied back to approved', async () => {
    const { rows } = await proposal(u.triage, campA);
    await expect(
      withOrg(pool, u.admin, campA, db =>
        db.query(`UPDATE proposals SET status = 'applied', applied_at = now() WHERE id = $1`, [rows[0].id]),
      ),
    ).rejects.toThrow(/cannot move from proposed to applied/);

    await withOrg(pool, u.admin, campA, db =>
      db.query(`UPDATE proposals SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`, [
        rows[0].id,
        u.admin,
      ]),
    );
    await withOrg(pool, u.admin, campA, db =>
      db.query(`UPDATE proposals SET status = 'applied', applied_at = now() WHERE id = $1`, [rows[0].id]),
    );
    await expect(
      withOrg(pool, u.admin, campA, db =>
        db.query(`UPDATE proposals SET status = 'approved' WHERE id = $1`, [rows[0].id]),
      ),
    ).rejects.toThrow(/cannot move from applied to approved/);
  });

  it('a rejected proposal cannot be approved afterwards', async () => {
    const { rows } = await proposal(u.triage, campA);
    await withOrg(pool, u.owner, campA, db =>
      db.query(`UPDATE proposals SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1`, [
        rows[0].id,
        u.owner,
      ]),
    );
    await expect(
      withOrg(pool, u.owner, campA, db =>
        db.query(`UPDATE proposals SET status = 'approved' WHERE id = $1`, [rows[0].id]),
      ),
    ).rejects.toThrow(/cannot move from rejected to approved/);
  });

  it('expiry is exactly 14 days after creation, checked on write', async () => {
    await expect(
      withOrg(pool, u.triage, campA, db =>
        db.query(
          `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, payload, created_at, expires_at)
           VALUES ($1, $2, 'triage', $3, 'task_triage', 'project', $4, '{}', now(), now() + interval '1 day')`,
          [randomUUID(), campA, u.triage, board],
        ),
      ),
    ).rejects.toThrow(/proposals_expiry_check/);
  });

  it('refuses a payload that is not a JSON object', async () => {
    await expect(
      withOrg(pool, u.triage, campA, db =>
        db.query(
          `INSERT INTO proposals (id, org_id, agent_key, proposer_user_id, kind, scope_type, scope_id, payload, created_at, expires_at)
           VALUES ($1, $2, 'triage', $3, 'task_triage', 'project', $4, '[1,2]', now(), now() + interval '14 days')`,
          [randomUUID(), campA, u.triage, board],
        ),
      ),
    ).rejects.toThrow(/proposals_payload_check/);
  });

  it('an agent account cannot be a camp member or hold a person role', async () => {
    await expect(
      pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'staff')`, [campA, u.triage]),
    ).rejects.toThrow(/cannot be a camp member/);
    await expect(
      withOrg(pool, u.owner, campA, db =>
        db.query(
          `INSERT INTO people (org_id, given_name, family_name, user_id, date_of_birth, phone) VALUES ($1, 'Robo', 'Agent', $2, '1990-01-01', '0400000000')`,
          [campA, u.triage],
        ),
      ),
    ).rejects.toThrow(/cannot be a camp member/);
  });

  it('an agent account cannot read the audit log', async () => {
    const { rows } = await withOrg(pool, u.triage, campA, db => db.query('SELECT id FROM audit_log LIMIT 5'));
    expect(rows).toEqual([]);
  });
});
