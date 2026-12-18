import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createClassService } from './ClassService';
import type { InMemoryClassRepository } from './InMemoryClassRepository';
import { painting, robotics, JULY_SESSION, enrolAsMember } from './__tests__/fixtures';
import { createCamp, linkTeacher, thrown, type Camp } from '../shared/__tests__/support';

/*
 * The instructor roster (the instructor portal's read): a teacher sees the enrolled campers of its own classes, as names and ages
 * only. Camp day is 10 July 2027 (Sydney). Robotics (8 to 12) is taught by the teacher; Painting by a second teacher.
 */

const CAMP_NOW = () => new Date('2027-07-10T12:00:00Z');
const ROBOTICS_TIMES = { startsAt: '2027-07-10T09:00:00Z', endsAt: '2027-07-10T12:00:00Z' };
const PAINTING_TIMES = { startsAt: '2027-07-10T13:00:00Z', endsAt: '2027-07-10T15:00:00Z' };
const ADA = '00000000-0000-4000-8000-0000000000a1';
const BEN = '00000000-0000-4000-8000-0000000000b2';
const CY = '00000000-0000-4000-8000-0000000000c3';
const DAN = '00000000-0000-4000-8000-0000000000d4';

async function build() {
  const camp: Camp = await createCamp('Australia/Sydney', '2027-07-10T12:00:00Z');
  const admin = camp.actor('admin');
  const teacher: Actor = camp.actor('teacher');
  const staff = camp.actor('staff');
  const store = camp.repos.classes as InMemoryClassRepository;
  store.seedTeacher(camp.orgId, 'teacher-two');
  const otherTeacher: Actor = { userId: 'teacher-two', orgId: camp.orgId, role: 'viewer', instructor: true };
  const classes = createClassService({
    repo: camp.repos.classes,
    timezoneOf: () => Promise.resolve('Australia/Sydney'),
    clock: CAMP_NOW,
  });

  const session = await classes.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  const live = await classes.publishSession(admin, session.value.id);
  if (!live.ok) {
    throw new Error('publish');
  }
  const teacherPersonId = await linkTeacher(camp, teacher.userId);
  const otherPersonId = await linkTeacher(camp, otherTeacher.userId);
  const added = await classes.addClass(admin, session.value.id, {
    ...robotics,
    capacity: 10,
    ...ROBOTICS_TIMES,
    instructorIds: [teacherPersonId],
  });
  const other = await classes.addClass(admin, session.value.id, {
    ...painting,
    ...PAINTING_TIMES,
    instructorIds: [otherPersonId],
  });
  if (!added.ok || !other.ok) {
    throw new Error('class');
  }
  store.seedCamper(camp.orgId, ADA, 'Ada Lovelace', '2019-07-09'); // 8 on 10 July 2027 (birthday tomorrow)
  store.seedCamper(camp.orgId, BEN, 'Ben Carter', '2017-03-01'); // 10
  store.seedCamper(camp.orgId, CY, 'Cy Dolan', '2019-01-01');
  store.seedCamper(camp.orgId, DAN, 'Dan Young', '2019-07-10'); // 8 on the day
  for (const camperId of [ADA, BEN, CY, DAN]) {
    const enrolled = await enrolAsMember(store, classes, admin, {
      classId: added.value.id,
      camperId,
      waitlistIfFull: false,
    });
    if (!enrolled.ok) {
      throw new Error(`enrol ${camperId}: ${enrolled.failure.message}`);
    }
  }

  // A camper can be enrolled only with a date of birth; one whose date is cleared later shows an unknown age, not an error.
  store.seedCamper(camp.orgId, CY, 'Cy Dolan', null);

  return { classes, teacher, otherTeacher, staff, roboticsId: added.value.id, paintingId: other.value.id };
}

describe('listMyRoster', () => {
  it('lists the enrolled campers of the teacher class by name, with the age on the camp day', async () => {
    const { classes, teacher, roboticsId } = await build();
    const roster = await classes.listMyRoster(teacher, roboticsId);

    expect(roster).toEqual([
      { camperId: ADA, name: 'Ada Lovelace', age: 8 },
      { camperId: BEN, name: 'Ben Carter', age: 10 },
      { camperId: CY, name: 'Cy Dolan', age: null },
      { camperId: DAN, name: 'Dan Young', age: 8 },
    ]);
  });

  it('returns only name and age: no other field exists on a roster row', async () => {
    const { classes, teacher, roboticsId } = await build();
    const roster = await classes.listMyRoster(teacher, roboticsId);

    for (const row of roster) {
      expect(Object.keys(row).sort()).toEqual(['age', 'camperId', 'name']);
    }
  });

  it('refuses a class the teacher does not teach', async () => {
    const { classes, teacher, paintingId } = await build();

    const refused = await thrown(() => classes.listMyRoster(teacher, paintingId));
    expect(refused.statusCode).toBe(403);
  });

  it('gives a non-teacher no roster', async () => {
    const { classes, staff, roboticsId } = await build();

    expect(await classes.listMyRoster(staff, roboticsId)).toEqual([]);
  });

  it('leaves the staff screen unchanged: staff still see every enrolled camper of the class', async () => {
    const { classes, staff, roboticsId } = await build();
    const enrolled = await classes.listEnrolments(staff, roboticsId);

    if (!enrolled.ok) {
      throw new Error('expected the enrolments');
    }
    expect(enrolled.value.map(e => e.camperName).sort()).toEqual(
      ['Ada Lovelace', 'Ben Carter', 'Cy Dolan', 'Dan Young'].sort(),
    );
  });

  it('shows the second teacher only its own roster', async () => {
    const { classes, otherTeacher, roboticsId, paintingId } = await build();

    expect(await classes.listMyRoster(otherTeacher, paintingId)).toEqual([]);
    const refused = await thrown(() => classes.listMyRoster(otherTeacher, roboticsId));
    expect(refused.statusCode).toBe(403);
  });
});
