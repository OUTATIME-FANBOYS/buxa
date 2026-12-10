import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { createClassFixture, type ClassFixture } from '../../classes/__tests__/pgClassFixture';
import { PgAssistantAudit, PgDraftStore, PgKillSwitchStore } from '../PgAssistantStore';
import type { AssistantCaller, DraftRecord } from '../types';

const url = process.env.DATABASE_URL;

/**
 * The assistant on Postgres: drafts and the kill switch are per person and per camp under row-level security (migration 0021). A
 * draft is visible only to the person who made it, in their camp. Only the camp's owner can turn the assistant on.
 */
describe.skipIf(!url)('camp assistant on Postgres: tenant isolation, one decision, owner-only kill switch', () => {
  const pool = new pg.Pool({ connectionString: url });
  beforeAll(async () => {
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
  });

  let fx: ClassFixture;
  let staffId: string;
  let adminId: string;
  let drafts: PgDraftStore;
  let killSwitch: PgKillSwitchStore;
  let audit: PgAssistantAudit;

  beforeEach(async () => {
    fx = await createClassFixture(pool);
    const tag = randomBytes(6).toString('hex');
    const staff = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Assistant staff') RETURNING id`,
      [`staff-${tag}@example.test`],
    );
    const admin = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name) VALUES ($1, 'Assistant admin') RETURNING id`,
      [`admin-${tag}@example.test`],
    );
    staffId = staff.rows[0]?.id ?? randomUUID();
    adminId = admin.rows[0]?.id ?? randomUUID();
    await pool.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'staff'), ($1, $3, 'admin')`, [
      fx.orgA,
      staffId,
      adminId,
    ]);
    drafts = new PgDraftStore(pool);
    killSwitch = new PgKillSwitchStore(pool);
    audit = new PgAssistantAudit(pool);
  });

  const ownerA = (): AssistantCaller => ({ userId: fx.actor.userId, orgId: fx.orgA });
  const staffA = (): AssistantCaller => ({ userId: staffId, orgId: fx.orgA });
  const ownerB = (): AssistantCaller => ({ userId: fx.otherActor.userId, orgId: fx.orgB });

  function draftFor(caller: AssistantCaller): DraftRecord {
    const now = new Date();

    return {
      id: randomUUID(),
      orgId: caller.orgId,
      userId: caller.userId,
      requestText: 'create a class',
      tool: 'class.create',
      args: { name: 'Robotics' },
      summary: 'Create class "Robotics"',
      current: null,
      next: { name: 'Robotics' },
      status: 'pending',
      createdAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
      decidedAt: null,
      decisionArgs: null,
      resultId: null,
    };
  }

  it('a draft is found by the person who made it, and by no one else, not even a colleague in the same camp', async () => {
    const draft = draftFor(ownerA());
    await drafts.insert(draft);

    expect((await drafts.find(ownerA(), draft.id))?.summary).toBe('Create class "Robotics"');
    expect(await drafts.find(staffA(), draft.id)).toBeNull();
    expect(await drafts.find(ownerB(), draft.id)).toBeNull();
  });

  it('a draft moves once: from pending to one decision, and a second move from pending is refused', async () => {
    const draft = draftFor(ownerA());
    await drafts.insert(draft);

    expect(await drafts.transition(ownerA(), draft.id, 'pending', { status: 'confirmed', at: new Date() })).toBe(true);
    expect(await drafts.transition(ownerA(), draft.id, 'pending', { status: 'refused', at: new Date() })).toBe(false);
    expect((await drafts.find(ownerA(), draft.id))?.status).toBe('confirmed');
  });

  it('the kill switch is off by default, and only the camp owner can turn it on', async () => {
    expect(await killSwitch.isEnabled(ownerA())).toBe(false);

    await expect(killSwitch.setEnabled({ userId: adminId, orgId: fx.orgA }, true)).rejects.toThrow(
      /Only the camp owner/,
    );
    expect(await killSwitch.isEnabled(ownerA())).toBe(false);

    await killSwitch.setEnabled(ownerA(), true);
    expect(await killSwitch.isEnabled(ownerA())).toBe(true);
    expect(await killSwitch.isEnabled(ownerB())).toBe(false);
  });

  it('an audit row names the person as actor and the assistant as the source, with the request and the decision', async () => {
    await audit.record({
      actor: ownerA(),
      action: 'assistant.refuse',
      entityId: 'class.create',
      data: {
        via: 'camp_assistant',
        request: 'create a class',
        tool: 'class.create',
        draft: null,
        decision: 'refused',
        reason: 'forbidden',
        result: null,
      },
    });

    const { rows } = await withOrg(pool, fx.actor.userId, fx.orgA, db =>
      db.query<{ actor_id: string; action: string; data: Record<string, unknown> }>(
        `SELECT actor_id, action, data FROM audit_log WHERE org_id = $1 AND action = 'assistant.refuse' AND entity = 'assistant'`,
        [fx.orgA],
      ),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: fx.actor.userId,
      action: 'assistant.refuse',
      data: { via: 'camp_assistant', request: 'create a class', decision: 'refused', reason: 'forbidden' },
    });
  });
});
