import { describe, expect, it } from 'vitest';
import { createOrgService } from '../../orgs/orgs';
import { createCamp, thrown, type Camp } from './support';

const CHECK_IN = '2027-07-10T16:00:00.000Z';

/** A camp in UTC with one adult, Ben, checked in at 16:00 UTC by staff: an open visit with a stored instant. */
async function build() {
  const camp: Camp = await createCamp('UTC', CHECK_IN);
  const admin = camp.actor('admin');
  const ben = await camp.people.create(admin, {
    phone: '+1 555 0100',
    givenName: 'Ben',
    familyName: 'Stone',
    roles: ['participant'],
    dateOfBirth: '1990-04-02',
  });
  await camp.memberships.add(admin, { personId: ben.id, plan: 'Summer', startsOn: '2027-07-01', endsOn: '2027-08-31' });
  const staff = camp.actor('staff');
  const open = await camp.attendance.checkIn(staff, { personId: ben.id, method: 'qr' });
  if (!open.ok) {
    throw new Error('check-in refused in test setup');
  }

  return { camp, admin, staff, benId: ben.id, orgs: createOrgService(camp.repos.orgs) };
}

const timeZoneAudit = (camp: Camp) => camp.audit().filter(row => row.action === 'camp.timezone_change');

describe('the camp time zone (OrgService.setTimeZone)', () => {
  it('lets an admin change the zone and writes one camp.timezone_change entry with the old and new zone', async () => {
    const { camp, admin, orgs } = await build();

    await orgs.setTimeZone(admin, { timezone: 'America/Los_Angeles' });

    expect((await camp.repos.orgs.get(admin.userId, admin.orgId)).timezone).toBe('America/Los_Angeles');
    const entries = timeZoneAudit(camp);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'camp.timezone_change',
      data: { from: 'UTC', to: 'America/Los_Angeles' },
    });
  });

  it('writes nothing when the zone is already the camp zone', async () => {
    const { camp, admin, orgs } = await build();

    await orgs.setTimeZone(admin, { timezone: 'UTC' });

    expect(timeZoneAudit(camp)).toHaveLength(0);
  });

  it('does not rewrite stored times: a visit checked in before the change reads the same instant after it', async () => {
    const { camp, admin, benId, orgs } = await build();
    const before = await camp.attendance.history(admin, benId);

    await orgs.setTimeZone(admin, { timezone: 'America/Los_Angeles' });

    expect(await camp.attendance.history(admin, benId)).toEqual(before);
    expect(before[0]?.checkedInAt).toBe(CHECK_IN);
  });

  it('refuses a zone the runtime does not list, with the field message, and changes nothing', async () => {
    const { camp, admin, orgs } = await build();

    const refused = await thrown(() => orgs.setTimeZone(admin, { timezone: 'Mars/Base' }));

    expect(refused).toMatchObject({ statusCode: 400, message: 'Choose a valid time zone.' });
    expect((await camp.repos.orgs.get(admin.userId, admin.orgId)).timezone).toBe('UTC');
    expect(timeZoneAudit(camp)).toHaveLength(0);
  });

  it('lets only org:update roles change it: staff and viewers are refused with 403', async () => {
    const { camp, staff, orgs } = await build();

    expect((await thrown(() => orgs.setTimeZone(staff, { timezone: 'Europe/Paris' }))).statusCode).toBe(403);
    expect((await thrown(() => orgs.setTimeZone(camp.actor('viewer'), { timezone: 'Europe/Paris' }))).statusCode).toBe(
      403,
    );
    expect(timeZoneAudit(camp)).toHaveLength(0);
  });
});
