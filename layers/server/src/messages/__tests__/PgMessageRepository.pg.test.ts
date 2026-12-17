import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import type { Actor } from '@buxa/domain';
import { PgMessageRepository } from '../PgMessageRepository';
import { listMessagesFor, markMessagesRead, postMessage } from '../messageService';

/*
 * Camp messages through the Postgres adapter (migration 0035): the post is audited in the same transaction, the audit row carries the
 * audience and never the body, and the home reads and marks read through row-level security. Skipped without DATABASE_URL.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('camp messages: Postgres adapter', () => {
  const pool = new pg.Pool({ connectionString: url });
  const tag = randomBytes(5).toString('hex');
  const repo = new PgMessageRepository(pool);
  const deps = { repo, now: () => new Date() };
  let camp = '';
  let admin: Actor = { userId: '', orgId: '', role: 'admin' };
  let guardian: Actor = { userId: '', orgId: '', role: 'viewer' };

  beforeAll(async () => {
    await migrate(pool);
    const org = await pool.query<{ id: string }>(
      `INSERT INTO orgs (name, slug, timezone) VALUES ('Messages PG', $1, 'Australia/Sydney') RETURNING id`,
      [`messages-pg-${tag}`],
    );
    camp = org.rows[0].id;
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) SELECT 'msg-' || $1 || '-' || n || '@example.test', 'u' || n FROM generate_series(1, 2) n RETURNING id`,
      [tag],
    );
    const [adminId, guardianId] = users.rows.map(r => r.id);
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'viewer')`, [
      camp,
      adminId,
      guardianId,
    ]);
    const person = await pool.query<{ id: string }>(
      `INSERT INTO people (org_id, given_name, family_name, date_of_birth, phone, user_id)
       VALUES ($1, 'Gia', 'Guardian', '1980-01-01', '+1 555 0102', $2) RETURNING id`,
      [camp, guardianId],
    );
    await pool.query(`INSERT INTO guardian_logins (org_id, user_id, person_id) VALUES ($1, $2, $3)`, [
      camp,
      guardianId,
      person.rows[0].id,
    ]);
    admin = { userId: adminId, orgId: camp, role: 'admin' };
    guardian = { userId: guardianId, orgId: camp, role: 'viewer' };
  });

  afterAll(async () => {
    await pool.end();
  });

  it('posts a message, audits it with the audience only, and the guardian sees it as new', async () => {
    const posted = await postMessage(deps, admin, {
      title: 'Sunscreen day',
      body: 'Please pack sunscreen.',
      audience: { kind: 'role', value: 'guardian' },
    });

    const audit = await withOrg(pool, admin.userId, camp, async db => {
      const { rows } = await db.query<{ entity_id: string; data: Record<string, unknown> }>(
        `SELECT entity_id, data FROM audit_log WHERE org_id = $1 AND action = 'message.post' AND entity_id = $2`,
        [camp, posted.id],
      );

      return rows;
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].data).toEqual({ audienceKind: 'role', audienceValue: 'guardian' });
    expect(JSON.stringify(audit[0].data)).not.toContain('sunscreen');

    const home = await listMessagesFor(deps, guardian);
    expect(home.messages.map(m => [m.title, m.unread])).toEqual([['Sunscreen day', true]]);

    await markMessagesRead(deps, guardian);
    const after = await listMessagesFor(deps, guardian);
    expect(after.messages.map(m => m.unread)).toEqual([false]);
  });
});
