import { describe, expect, it } from 'vitest';
import { PersonSchema, PersonSummarySchema } from '@buxa/contracts';
import { createClassService } from '../../classes/ClassService';
import type { InMemoryClassRepository } from '../../classes/InMemoryClassRepository';
import { JULY_SESSION, enrolAsMember, robotics } from '../../classes/__tests__/fixtures';
import { createOrgService } from '../../orgs/orgs';
import { createCamp, linkTeacher, thrown, type Camp } from './support';

/*
 * Phase 6 exit test, instructor data: an instructor cannot read a contact detail or a medical note. The data the services return to
 * an instructor-view viewer (a viewer whose person is an instructor) is checked field by field, not only the permission table. The
 * camper is stored with contact and emergency-contact values (made-up); none may come back, and the contact fields come back null.
 */

const ROBOTICS_TIMES = { startsAt: '2027-07-10T09:00:00Z', endsAt: '2027-07-10T12:00:00Z' };
const SENSITIVE = [
  'kim.camp@example.test',
  '+1 555 0142',
  'Gus Guardian',
  '+1 555 0177',
  'peanut allergy',
  '1985-06-15',
];
const MEDICAL_KEY = /medical|allerg|diagnos|medication|dietary|notes?$/i;

async function build() {
  const camp: Camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const teacher = camp.actor('teacher');
  const classes = createClassService({ repo: camp.repos.classes, timezoneOf: () => Promise.resolve('UTC') });
  const store = camp.repos.classes as InMemoryClassRepository;
  const guardian = await camp.people.create(admin, {
    givenName: 'Gus',
    familyName: 'Guardian',
    dateOfBirth: '1980-01-01',
    phone: '+1 555 0177',
    roles: ['guardian'],
    newHouseholdName: 'Camp family',
    relationship: 'Parent',
  });
  const kim = await camp.people.create(admin, {
    givenName: 'Kim',
    familyName: 'Camp',
    dateOfBirth: '1985-06-15',
    email: 'kim.camp@example.test',
    phone: '+1 555 0142',
    roles: ['participant'],
    householdId: guardian.households[0].id,
    relationship: 'Child',
    emergencyContact: { name: 'Gus Guardian', phone: '+1 555 0177', relationship: 'peanut allergy' },
  });
  store.seedCamper(camp.orgId, kim.id, 'Kim Camp', '2015-03-01');
  const session = await classes.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  await classes.publishSession(admin, session.value.id);
  const added = await classes.addClass(admin, session.value.id, {
    ...robotics,
    capacity: 10,
    ...ROBOTICS_TIMES,
    instructorIds: [await linkTeacher(camp, teacher.userId)],
  });
  if (!added.ok) {
    throw new Error('class');
  }
  const enrolled = await enrolAsMember(store, classes, admin, {
    classId: added.value.id,
    camperId: kim.id,
    waitlistIfFull: false,
  });
  if (!enrolled.ok) {
    throw new Error('enrol');
  }

  return { camp, teacher, staff: camp.actor('staff'), kim, guardian };
}

const summaryKeys = Object.keys(PersonSummarySchema.shape).sort();
const personKeys = Object.keys(PersonSchema.shape).sort();

describe('an instructor reading a person in its own class', () => {
  it('gets the person with every contact and child-detail field null or empty', async () => {
    const { camp, teacher, kim } = await build();
    const person = await camp.people.get(teacher, kim.id, 'teacher@example.org');

    expect(Object.keys(person).sort()).toEqual(personKeys);
    expect(person).toMatchObject({
      dateOfBirth: null,
      email: null,
      phone: null,
      isMinor: null,
      memberships: null,
      hasActiveBadge: null,
      status: null,
      onSite: null,
      emergencyContact: null,
      canEditEmergencyContact: false,
      households: [],
    });
  });

  it('carries none of the stored contact or emergency-contact values anywhere in the person', async () => {
    const { camp, teacher, kim } = await build();
    const text = JSON.stringify(await camp.people.get(teacher, kim.id));

    for (const value of SENSITIVE) {
      expect(text).not.toContain(value);
    }
  });

  it('is shown the same person to staff with the contact intact, so the test would catch a hidden field', async () => {
    const { camp, staff, kim } = await build();
    const person = await camp.people.get(staff, kim.id);

    expect(person.email).toBe('kim.camp@example.test');
    expect(person.phone).toBe('+1 555 0142');
    expect(person.emergencyContact?.name).toBe('Gus Guardian');
  });

  it('gets list and page rows with only the summary keys, and no contact value', async () => {
    const { camp, teacher, kim } = await build();
    const rows = await camp.people.list(teacher);
    const page = await camp.people.listPage(teacher, {});

    expect(rows.map(r => r.id)).toEqual([kim.id]);
    expect(page.people.map(r => r.id)).toEqual([kim.id]);
    for (const row of [...rows, ...page.people]) {
      expect(Object.keys(row).sort()).toEqual(summaryKeys);
      expect(row.status).toBeNull();
      expect(row.onSite).toBeNull();
    }
    const text = JSON.stringify([rows, page]);
    for (const value of SENSITIVE) {
      expect(text).not.toContain(value);
    }
  });

  it('has no medical key on any person shape it can read', async () => {
    const { camp, teacher, kim } = await build();
    const person = await camp.people.get(teacher, kim.id);

    expect([...Object.keys(person), ...personKeys, ...summaryKeys].filter(key => MEDICAL_KEY.test(key))).toEqual([]);
  });

  it('is refused the household (the guardians and their contact) and the emergency-contact edit', async () => {
    const { camp, teacher, kim, guardian } = await build();

    expect((await thrown(() => camp.people.getHousehold(teacher, guardian.households[0].id))).statusCode).toBe(403);
    expect((await thrown(() => camp.people.listHouseholds(teacher))).statusCode).toBe(403);
    const edit = { name: 'X', phone: '+1 555 0100', relationship: '' };
    expect(
      (await thrown(() => camp.people.updateEmergencyContact(teacher, kim.id, edit, 'teacher@example.org'))).statusCode,
    ).toBe(403);
  });

  it('cannot read the guardian, who is outside its classes', async () => {
    const { camp, teacher, guardian } = await build();

    expect((await thrown(() => camp.people.get(teacher, guardian.id))).statusCode).toBe(403);
  });
});

describe('an instructor reading the camp members', () => {
  it('is refused the member list, so no member email comes back', async () => {
    const { camp, teacher } = await build();
    const orgs = createOrgService(camp.store);

    expect((await thrown(() => orgs.listMembers(teacher))).statusCode).toBe(403);
  });

  it('is a real control: an admin gets the same list with the member emails', async () => {
    const { camp } = await build();
    const listed = await createOrgService(camp.store).listMembers(camp.actor('admin'));

    expect(listed.members.some(m => m.email === 'teacher@example.org')).toBe(true);
  });

  it('is refused the membership list of a camper in its class', async () => {
    const { camp, teacher, kim } = await build();

    expect((await thrown(() => camp.memberships.listFor(teacher, kim.id))).statusCode).toBe(403);
  });
});
