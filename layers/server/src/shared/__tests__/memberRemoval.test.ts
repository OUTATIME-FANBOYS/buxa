import { describe, expect, it } from 'vitest';
import { createOrgService } from '../../orgs/orgs';
import { createCamp, type Camp } from './support';

/** Removing a member, in memory: who may, and whom. The Postgres side is libs/db/test/member-removal.test.ts. */

async function secondOwner(camp: Camp, expiresAt?: string): Promise<string> {
  const user = await camp.store.upsertFromIdentity({ authId: 'owner-two', email: 'o2@example.org', name: 'O Two' });
  camp.store.members.push({ orgId: camp.orgId, userId: user.id, role: 'owner', expiresAt });

  return user.id;
}

describe('removing a member (in memory)', () => {
  it('lets an admin remove staff, and audits it', async () => {
    const camp = await createCamp();
    const staffId = camp.actor('staff').userId;
    await createOrgService(camp.store).removeMember(camp.actor('admin'), staffId);

    expect(camp.store.members.map(m => m.userId)).not.toContain(staffId);
    expect(camp.audit().at(-1)).toMatchObject({ action: 'member.remove', entityId: staffId });
  });

  it('refuses staff and viewers', async () => {
    const camp = await createCamp();
    const orgs = createOrgService(camp.store);
    for (const role of ['staff', 'viewer'] as const) {
      await expect(orgs.removeMember(camp.actor(role), camp.actor('teacher').userId)).rejects.toMatchObject({
        statusCode: 403,
      });
    }
  });

  it('refuses removing yourself, and an admin removing the owner', async () => {
    const camp = await createCamp();
    const orgs = createOrgService(camp.store);
    const owner = camp.actor('owner');
    await expect(orgs.removeMember(owner, owner.userId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(orgs.removeMember(camp.actor('admin'), owner.userId)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuses removing an owner when no other owner keeps access for good', async () => {
    const camp = await createCamp();
    const other = await secondOwner(camp, '2099-01-01T00:00:00.000Z');
    const actor = { ...camp.actor('owner'), userId: other };

    await expect(createOrgService(camp.store).removeMember(actor, camp.actor('owner').userId)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('lets an owner remove a second owner', async () => {
    const camp = await createCamp();
    const other = await secondOwner(camp);
    await createOrgService(camp.store).removeMember(camp.actor('owner'), other);

    expect(camp.store.members.map(m => m.userId)).not.toContain(other);
  });
});
