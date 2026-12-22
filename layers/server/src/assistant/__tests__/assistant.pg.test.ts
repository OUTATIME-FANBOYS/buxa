import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, withOrg } from '@buxa/db';
import { createClassFixture, type ClassFixture } from '../../classes/__tests__/pgClassFixture';
import { PgAssistantAudit, PgDraftStore, PgKillSwitchStore, pgKnownNames, PgChatStore } from '../PgAssistantStore';
import type { AssistantCaller, DraftRecord } from '../types';

const url = process.env.DATABASE_URL;

/**
 * The assistant on Postgres: drafts and the kill switch are per person and per camp under row-level security. A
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

  it('an assistant.read row keeps its ids, counts and cursor, and only the camp admin or owner can read it', async () => {
    const cursorAfter = randomUUID();
    await audit.record({
      actor: staffA(),
      action: 'assistant.read',
      entityId: 'sessions.list',
      data: {
        via: 'camp_assistant',
        tool: 'sessions.list',
        recordIds: [randomUUID(), randomUUID()],
        returned: 2,
        total: 30,
        truncated: true,
        cursorAfter,
        fieldsDropped: ['contact'],
      },
    });
    const readRows = (userId: string) =>
      withOrg(pool, userId, fx.orgA, db =>
        db.query<{ cursor: string | null; returned: string }>(
          `SELECT data->>'cursorAfter' AS cursor, data->>'returned' AS returned
             FROM audit_log WHERE org_id = $1 AND action = 'assistant.read' AND entity = 'assistant' AND data->>'tool' = 'sessions.list'`,
          [fx.orgA],
        ),
      );

    const asAdmin = await readRows(adminId);
    expect(asAdmin.rows).toEqual([{ cursor: cursorAfter, returned: '2' }]);
    const asStaff = await readRows(staffId);
    expect(asStaff.rows).toHaveLength(0);
  });

  it('role switches are on by default, and changing them stays inside the camp', async () => {
    expect(await killSwitch.roles(ownerA())).toEqual({ admins: true, teachers: true });

    await killSwitch.setRoles(ownerA(), { admins: true, teachers: false });

    expect(await killSwitch.roles(ownerA())).toEqual({ admins: true, teachers: false });
    expect(await killSwitch.roles(ownerB())).toEqual({ admins: true, teachers: true });
  });

  it('recent activity names the person, and shows only this camp', async () => {
    await audit.record({
      actor: ownerA(),
      action: 'assistant.discard',
      entityId: randomUUID(),
      data: {
        via: 'camp_assistant',
        request: 'make a session',
        tool: 'session.propose',
        draft: null,
        decision: 'discarded',
        reason: null,
        result: null,
      },
    });

    const mine = await audit.activity(ownerA());

    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ person: 'Class test staff', action: 'assistant.discard' });
    expect(await audit.activity(ownerB())).toEqual([]);
  });

  it('lists camper and emergency contact names for the camp, and no other camp', async () => {
    const camper = await fx.addPerson(fx.orgA, '2017-01-01', 'Zephyrine');
    await withOrg(pool, fx.actor.userId, fx.orgA, async db => {
      await db.query(`INSERT INTO person_roles (org_id, person_id, role) VALUES ($1, $2, 'camper')`, [fx.orgA, camper]);
      await db.query(
        `UPDATE people SET emergency_contact_name = 'Aunt Ottoline', emergency_contact_phone = '+1 555 0101',
                  emergency_contact_relationship = 'aunt' WHERE id = $1`,
        [camper],
      );
    });
    await fx.addPerson(fx.orgB, '2017-01-01', 'Elsewhere');

    const names = await pgKnownNames(pool)(ownerA());

    expect(names).toEqual(expect.arrayContaining(['Zephyrine Test', 'Aunt Ottoline']));
    expect(names).not.toContain('Elsewhere Test');
  });

  it('a chat is read, added to and deleted by its owner only, not even the camp owner or another camp', async () => {
    const chats = new PgChatStore(pool);
    const id = randomUUID();
    const mine = staffA();
    await chats.create(mine, { id, title: 'Mine', createdAt: new Date() });
    await chats.append(mine, id, [{ from: 'you', text: 'hello' }]);
    const long = new Date(0);

    expect(await chats.messages(mine, id, long)).toEqual([{ from: 'you', text: 'hello' }]);
    for (const other of [ownerA(), { userId: adminId, orgId: fx.orgA }, ownerB()]) {
      expect(await chats.list(other, long)).toEqual([]);
      expect(await chats.messages(other, id, long)).toBeNull();
      expect(await chats.remove(other, id)).toBe(false);
      await expect(chats.append(other, id, [{ from: 'you', text: 'intruder' }])).rejects.toThrow();
    }
    // Row-level security itself: the owner's own queries see no row of another person's chat.
    const seen = await withOrg(pool, fx.actor.userId, fx.orgA, db =>
      db.query('SELECT 1 FROM assistant_messages WHERE chat_id = $1', [id]),
    );
    expect(seen.rows).toHaveLength(0);

    expect(await chats.remove(mine, id)).toBe(true);
    const left = await pool.query('SELECT 1 FROM assistant_messages WHERE chat_id = $1', [id]);
    expect(left.rows).toHaveLength(0);
  });

  it('the retention function deletes old chats and old unconfirmed request text, and no web login may run it', async () => {
    const chats = new PgChatStore(pool);
    const old = randomUUID();
    const recent = randomUUID();
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    await chats.create(staffA(), { id: old, title: 'Old', createdAt: daysAgo(31) });
    await chats.append(staffA(), old, [{ from: 'you', text: 'old' }]);
    await chats.create(ownerB(), { id: recent, title: 'Recent', createdAt: daysAgo(29) });
    const aged = await oldDraft(staffA(), 'pending');
    const confirmed = await oldDraft(staffA(), 'confirmed');

    await expect(
      withOrg(pool, staffId, fx.orgA, db => db.query('SELECT buxa_delete_expired_assistant_data()')),
    ).rejects.toThrow(/permission denied/);
    await pool.query('SELECT buxa_delete_expired_assistant_data()');

    const left = await pool.query<{ id: string }>('SELECT id FROM assistant_chats WHERE id = ANY($1::uuid[])', [
      [old, recent],
    ]);
    expect(left.rows.map(row => row.id)).toEqual([recent]);
    expect(await requestOf(aged)).toBe('[removed]');
    expect(await requestOf(confirmed)).toBe('Make a session');
  });

  it("a person opening the panel clears their own old chats and request text, and no one else's", async () => {
    const chats = new PgChatStore(pool);
    const mine = randomUUID();
    const theirs = randomUUID();
    const old = new Date(Date.now() - 31 * 86_400_000);
    const before = new Date(Date.now() - 30 * 86_400_000);
    await chats.create(staffA(), { id: mine, title: 'Mine', createdAt: old });
    await chats.create(ownerA(), { id: theirs, title: 'Theirs', createdAt: old });
    const own = await oldDraft(staffA(), 'pending');
    const other = await oldDraft(ownerA(), 'pending');

    expect(await chats.removeExpired(staffA(), before)).toBeGreaterThanOrEqual(1);
    await drafts.forgetRequests(staffA(), before);

    const left = await pool.query('SELECT id FROM assistant_chats WHERE id = ANY($1::uuid[])', [[mine, theirs]]);
    expect(left.rows).toEqual([{ id: theirs }]);
    expect(await requestOf(own)).toBe('[removed]');
    expect(await requestOf(other)).toBe('Make a session');
  });

  async function oldDraft(caller: AssistantCaller, status: 'pending' | 'confirmed'): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO assistant_drafts (id, org_id, user_id, request_text, tool, args, preview, status, created_at, expires_at, decided_at)
       VALUES ($1, $2, $3, 'Make a session', 'session.propose', '{}', '{}', $4, now() - interval '31 days',
               now() - interval '30 days', CASE WHEN $4 = 'pending' THEN NULL ELSE now() END)`,
      [id, caller.orgId, caller.userId, status],
    );

    return id;
  }

  async function requestOf(id: string): Promise<string> {
    const { rows } = await pool.query<{ request_text: string }>(
      'SELECT request_text FROM assistant_drafts WHERE id = $1',
      [id],
    );

    return rows[0]?.request_text ?? '';
  }
});
