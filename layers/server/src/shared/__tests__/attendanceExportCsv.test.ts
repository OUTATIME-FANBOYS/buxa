import { describe, expect, it } from 'vitest';
import { createCamp, type Camp } from './support';

// 16:00 UTC on 10 July 2027 is 09:00 in Los Angeles (PDT, UTC-07:00).
const CHECK_IN = '2027-07-10T16:00:00Z';

/** A camp in UTC with one adult, Ben, checked in at 16:00 UTC by staff. */
async function build(): Promise<{ camp: Camp; admin: ReturnType<Camp['actor']> }> {
  const camp = await createCamp('UTC', CHECK_IN);
  const admin = camp.actor('admin');
  const ben = await camp.people.create(admin, {
    phone: '+1 555 0100',
    givenName: 'Ben',
    familyName: 'Stone',
    roles: ['participant'],
    dateOfBirth: '1990-04-02',
  });
  await camp.memberships.add(admin, { personId: ben.id, plan: 'Summer', startsOn: '2027-07-01', endsOn: '2027-08-31' });
  const open = await camp.attendance.checkIn(camp.actor('staff'), { personId: ben.id, method: 'qr' });
  if (!open.ok) {
    throw new Error('check-in refused in test setup');
  }

  return { camp, admin };
}

describe('the attendance CSV export carries its zone', () => {
  it('writes each time with the camp zone offset, and a last column that names the zone', async () => {
    const { camp, admin } = await build();

    const csv = await camp.attendance.exportCsv(admin, {
      filter: { from: '2027-07-10', to: '2027-07-10' },
      fields: ['person', 'in'],
      display: { timeZone: 'America/Los_Angeles', clockFormat: '24h' },
    });

    const [header, row] = csv.split(/\r?\n/);
    expect(header?.endsWith(',Camp time zone')).toBe(true);
    expect(row).toContain(',2027-07-10T09:00:00-07:00,America/Los_Angeles');
    expect(row).not.toContain('Jul');
  });

  it('puts no comment row above the header', async () => {
    const { camp, admin } = await build();

    const csv = await camp.attendance.exportCsv(admin, {
      filter: { from: '2027-07-10', to: '2027-07-10' },
      fields: ['in'],
      display: { timeZone: 'UTC', clockFormat: '24h' },
    });

    const [header] = csv.split(/\r?\n/);
    expect(header?.endsWith(',Camp time zone')).toBe(true);
    expect(csv.startsWith('#')).toBe(false);
  });
});
