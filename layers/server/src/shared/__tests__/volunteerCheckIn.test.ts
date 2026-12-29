import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createCamp, thrown } from './support';

/*
 * A volunteer checks people in and out and reads nothing else (#608). The actor is a viewer in the volunteer view; the database
 * side of the same rule is libs/db/test/volunteer-check-in.pg.test.ts.
 */

async function build() {
  const camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const volunteer: Actor = { ...camp.actor('viewer'), volunteer: 'check_in' };
  const parent = await camp.people.create(admin, {
    givenName: 'Pat',
    familyName: 'Camp',
    roles: ['guardian'],
    newHouseholdName: 'Camp family',
    responsibility: 'guardian_pickup',
    phone: '+1 555 0100',
    email: 'pat@example.org',
    dateOfBirth: '1985-06-15',
  });
  const child = await camp.people.create(admin, {
    givenName: 'Kim',
    familyName: 'Camp',
    roles: ['camper'],
    householdId: parent.households?.[0].id,
    relationship: 'Parent',
    dateOfBirth: '2018-03-01',
    phone: '+1 555 0101',
  });
  await camp.memberships.add(admin, {
    personId: child.id,
    plan: 'Summer',
    startsOn: '2027-07-01',
    endsOn: '2027-08-31',
  });

  return { camp, admin, volunteer, parent, child };
}

describe('a volunteer at check-in', () => {
  it('finds by name, with name and status only', async () => {
    const { camp, volunteer, child } = await build();

    const found = await camp.people.findForCheckIn(volunteer, 'kim');

    expect(found).toEqual([
      {
        id: child.id,
        givenName: 'Kim',
        familyName: 'Camp',
        roles: [],
        status: 'valid',
        onSite: false,
        archived: false,
      },
    ]);
    expect(await camp.people.findForCheckIn(volunteer, 'pat@example.org')).toEqual([]);
  });

  it('checks a child in and out to a guardian, and gets no staff names, notes or contacts', async () => {
    const { camp, volunteer, parent, child } = await build();

    const arrived = await camp.attendance.checkIn(volunteer, { personId: child.id, method: 'manual', note: 'late' });
    expect(arrived).toMatchObject({ ok: true, entry: { checkedInByName: null, note: null, className: null } });

    const [row] = await camp.attendance.onSite(volunteer);
    expect(row.person.roles).toEqual([]);
    expect(row.pickupOptions).toEqual([{ personId: parent.id, name: 'Pat Camp', relationship: expect.any(String) }]);
    expect(JSON.stringify(row)).not.toMatch(/555 010|pat@example|2018-03-01/);

    const left = await camp.attendance.checkOut(volunteer, { personId: child.id, collectedByPersonId: parent.id });
    expect(left).toMatchObject({ ok: true, entry: { collectedByName: null, checkedOutByName: null } });
  });

  it('cannot override', async () => {
    const { camp, volunteer, child } = await build();
    await camp.attendance.checkIn(volunteer, { personId: child.id, method: 'manual' });

    const refused = await camp.attendance.checkOut(volunteer, { personId: child.id, overrideReason: 'Aunt came' });

    expect(refused).toMatchObject({ ok: false, reason: 'pickup_required', canOverride: false });
  });

  it('cannot read people, the log, history, totals or the export', async () => {
    const { camp, volunteer, child } = await build();
    const range = { from: '2027-07-10', to: '2027-07-10' };

    for (const work of [
      () => camp.people.list(volunteer),
      () => camp.people.get(volunteer, child.id),
      () => camp.attendance.log(volunteer, range),
      () => camp.attendance.history(volunteer, child.id),
      () => camp.attendance.onSiteCounts(volunteer),
      () => camp.attendance.visitorDays(volunteer, range),
      () => camp.attendance.filterChoices(volunteer),
      () => camp.attendance.exportCsv(volunteer, { filter: range, fields: [], display: { timeZone: 'UTC' } as never }),
    ]) {
      expect((await thrown(work)).statusCode).toBe(403);
    }
  });

  it('who may not check in (under 18) is refused everything at check-in', async () => {
    const { camp, volunteer, child } = await build();
    const young: Actor = { ...volunteer, volunteer: 'no_check_in' };

    for (const work of [
      () => camp.people.findForCheckIn(young, 'kim'),
      () => camp.attendance.onSite(young),
      () => camp.attendance.checkIn(young, { personId: child.id, method: 'manual' }),
    ]) {
      expect((await thrown(work)).statusCode).toBe(403);
    }
  });
});
