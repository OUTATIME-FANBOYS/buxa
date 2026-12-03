import { describe, expect, it } from 'vitest';
import type { CampRole } from '@buxa/domain';
import { createCamp, type Camp } from './support';

const FROM = '2027-07-01T00:00:00Z';
const TO = '2027-08-01T00:00:00Z';

/**
 * A household with a guardian, so a camper can be added to it: a camper needs a household that has a parent or guardian.
 * Returns the household's id.
 */
async function guardianHousehold(camp: Camp, familyName: string): Promise<string> {
  const admin = camp.actor('admin');
  const guardian = await camp.people.create(admin, {
    dateOfBirth: '1985-06-15',
    phone: '+1 555 0100',
    givenName: 'Parent',
    familyName,
    roles: ['guardian'],
    newHouseholdName: `${familyName} family`,
    relationship: 'Mother',
  });
  const household = (await camp.people.get(admin, guardian.id)).households[0];

  return household.id;
}

/** A person on the roster with a membership that covers the test week, so they can check in. A camper joins a guardian's household. */
async function person(camp: Camp, givenName: string, roles: CampRole[]): Promise<string> {
  const admin = camp.actor('admin');
  const isCamper = roles.includes('camper');
  const householdId = isCamper ? await guardianHousehold(camp, `${givenName}-family`) : undefined;
  const created = await camp.people.create(admin, {
    phone: '+1 555 0100',
    givenName,
    familyName: 'Test',
    roles,
    dateOfBirth: '2014-03-01',
    ...(householdId ? { householdId, relationship: 'Child' } : {}),
  });
  await camp.memberships.add(admin, {
    personId: created.id,
    plan: 'Summer',
    startsOn: '2027-07-01',
    endsOn: '2027-08-31',
  });

  return created.id;
}

/** Checks the person in at `at` (camp time is the London or New York clock of the test camp). */
async function checkIn(camp: Camp, personId: string, at: string): Promise<void> {
  camp.at(at);
  const result = await camp.attendance.checkIn(camp.actor('staff'), { personId, method: 'qr' });
  if (!result.ok) {
    throw new Error('check-in refused in test setup');
  }
}

/** The visit's check-out, or null while it is open. */
async function checkedOutAt(camp: Camp, personId: string): Promise<string | null | undefined> {
  const visits = await camp.repos.attendance.log(camp.actor('admin').userId, camp.orgId, { from: FROM, to: TO });

  return visits.find(v => v.personId === personId)?.checkedOutAt;
}

const autoCheckOutAudit = (camp: Camp) => camp.audit().filter(a => a.action === 'attendance.auto_check_out');

describe('closeCamperVisitsEverywhere (23:00 camp time)', () => {
  it('leaves a camper open at 22:59 camp time', async () => {
    const camp = await createCamp('Europe/London', '2027-07-10T08:00:00Z');
    const cara = await person(camp, 'Cara', ['camper']);
    await checkIn(camp, cara, '2027-07-10T08:00:00Z');

    const sweep = await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T21:59:00Z'));

    expect(sweep.closed).toBe(0);
    expect(await checkedOutAt(camp, cara)).toBeNull();
  });

  it('closes a camper at 23:00 camp time on the day the visit started, at that 23:00', async () => {
    const camp = await createCamp('Europe/London', '2027-07-10T08:00:00Z');
    const cara = await person(camp, 'Cara', ['camper']);
    await checkIn(camp, cara, '2027-07-10T08:00:00Z');

    const sweep = await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T22:00:00Z'));

    expect(sweep).toEqual({ camps: 1, closed: 1 });
    expect(await checkedOutAt(camp, cara)).toBe('2027-07-10T22:00:00.000Z');
    expect(await camp.repos.attendance.openFor(camp.actor('admin').userId, camp.orgId, cara)).toBeNull();
  });

  it('writes one audit entry per closed visit, with no user (the system)', async () => {
    const camp = await createCamp('Europe/London', '2027-07-10T08:00:00Z');
    const cara = await person(camp, 'Cara', ['camper']);
    const sam = await person(camp, 'Sam', ['camper']);
    await checkIn(camp, cara, '2027-07-10T08:00:00Z');
    await checkIn(camp, sam, '2027-07-10T09:00:00Z');

    await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T22:00:00Z'));

    const entries = autoCheckOutAudit(camp);
    expect(entries).toHaveLength(2);
    expect(entries.every(e => e.actorId === null)).toBe(true);
    expect(entries.map(e => e.entityId).sort()).toEqual(
      camp
        .audit()
        .filter(a => a.action === 'attendance.check_in')
        .map(a => a.entityId)
        .sort(),
    );
  });

  it('leaves a staff visit open after 23:00', async () => {
    const camp = await createCamp('Europe/London', '2027-07-10T08:00:00Z');
    const tess = await person(camp, 'Tess', ['instructor']);
    await checkIn(camp, tess, '2027-07-10T08:00:00Z');

    const sweep = await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T23:30:00Z'));

    expect(sweep.closed).toBe(0);
    expect(await checkedOutAt(camp, tess)).toBeNull();
    expect(autoCheckOutAudit(camp)).toHaveLength(0);
  });

  it('closes nothing more when it runs twice', async () => {
    const camp = await createCamp('Europe/London', '2027-07-10T08:00:00Z');
    const cara = await person(camp, 'Cara', ['camper']);
    await checkIn(camp, cara, '2027-07-10T08:00:00Z');

    const first = await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T22:00:00Z'));
    const second = await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-10T22:30:00Z'));

    expect(first.closed).toBe(1);
    expect(second.closed).toBe(0);
    expect(autoCheckOutAudit(camp)).toHaveLength(1);
    expect(await checkedOutAt(camp, cara)).toBe('2027-07-10T22:00:00.000Z');
  });

  it('uses the 23:00 of the camp it is in: a New York camp closes at 23:00 EDT', async () => {
    const camp = await createCamp('America/New_York', '2027-07-10T13:00:00Z');
    const cara = await person(camp, 'Cara', ['camper']);
    await checkIn(camp, cara, '2027-07-10T13:00:00Z');

    // 23:00 EDT on 10 July is 03:00 UTC on 11 July. A London 23:00 (22:00 UTC) would have closed it already.
    expect((await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-11T02:59:00Z'))).closed).toBe(0);
    expect(await checkedOutAt(camp, cara)).toBeNull();

    expect((await camp.attendance.closeCamperVisitsEverywhere(new Date('2027-07-11T03:00:00Z'))).closed).toBe(1);
    expect(await checkedOutAt(camp, cara)).toBe('2027-07-11T03:00:00.000Z');
  });
});
