import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createClassService } from '../../classes/ClassService';
import type { InMemoryClassRepository } from '../../classes/InMemoryClassRepository';
import type { InMemoryGroupRepository } from '../../groups/InMemoryGroupRepository';
import { painting, robotics, JULY_SESSION, enrolAsMember } from '../../classes/__tests__/fixtures';
import { createCamp, linkTeacher, thrown, type Camp } from './support';

// The Students list is the teacher's own campers. The check-in option is what gives the page, so the teacher here has it.
const withCheckIn = (actor: Actor): Actor => ({ ...actor, options: ['instructor.check_in_out'] });

/*
 * Camp: Kim and Lia are enrolled in Robotics (the teacher's class); Mo is enrolled in Painting (not the teacher's); Ned is in no class.
 * Lia is also waitlisted in Painting, so a waitlisted place must not appear. Every refusal is a 403 with no data.
 */
const ROBOTICS_TIMES = { startsAt: '2027-07-10T09:00:00Z', endsAt: '2027-07-10T12:00:00Z' };
const PAINTING_TIMES = { startsAt: '2027-07-10T13:00:00Z', endsAt: '2027-07-10T15:00:00Z' };
const STUDENT_KEYS = ['camperId', 'camperName', 'classId', 'className'];

async function build() {
  const camp: Camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const teacher = withCheckIn(camp.actor('teacher'));
  const plainTeacher = camp.actor('teacher');
  const staff = camp.actor('staff');
  const classes = createClassService({ repo: camp.repos.classes, timezoneOf: () => Promise.resolve('UTC') });

  const adult = (givenName: string) =>
    camp.people.create(admin, {
      dateOfBirth: '1985-06-15',
      phone: '+1 555 0100',
      givenName,
      familyName: 'Camp',
      roles: ['participant'],
    });
  const kim = await adult('Kim');
  const lia = await adult('Lia');
  const mo = await adult('Mo');
  const ned = await adult('Ned');
  const store = camp.repos.classes as InMemoryClassRepository;
  for (const p of [kim, lia, mo, ned]) {
    await camp.memberships.add(admin, { personId: p.id, plan: 'Summer', startsOn: '2027-07-01', endsOn: '2027-08-31' });
    store.seedCamper(camp.orgId, p.id, p.givenName, '2015-03-01');
  }

  const session = await classes.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  await classes.publishSession(admin, session.value.id);
  (camp.repos.groups as InMemoryGroupRepository).seedSession({
    id: session.value.id,
    orgId: camp.orgId,
    name: JULY_SESSION.name,
    startsOn: JULY_SESSION.startsOn,
    endsOn: JULY_SESSION.endsOn,
  });
  const addClass = async (cls: typeof robotics, times: typeof ROBOTICS_TIMES, instructorIds: string[] = []) => {
    const added = await classes.addClass(admin, session.value.id, { ...cls, ...times, instructorIds });
    if (!added.ok) {
      throw new Error(added.failure.message);
    }

    return added.value.id;
  };
  const teacherPersonId = await linkTeacher(camp, teacher.userId);
  const roboticsId = await addClass(robotics, ROBOTICS_TIMES, [teacherPersonId]);
  const paintingId = await addClass(painting, PAINTING_TIMES);
  for (const [classId, camperId] of [
    [roboticsId, kim.id],
    [roboticsId, lia.id],
    [paintingId, mo.id],
  ] as const) {
    const r = await enrolAsMember(store, classes, admin, { classId, camperId, waitlistIfFull: false });
    if (!r.ok) {
      throw new Error(r.failure.message);
    }
  }
  // Painting is full for Lia: she is waitlisted, not enrolled.
  const waitlisted = await enrolAsMember(store, classes, admin, {
    classId: paintingId,
    camperId: lia.id,
    waitlistIfFull: true,
  });
  if (!waitlisted.ok) {
    throw new Error(waitlisted.failure.message);
  }

  return { camp, teacher, plainTeacher, staff, service: classes, roboticsId, paintingId, kim, lia, mo, ned };
}

describe('teacher: the Students list is limited to its own classes', () => {
  it('lists only the enrolled campers of its own classes, one row each, with name and class only', async () => {
    const { teacher, kim, lia, roboticsId, service } = await build();
    const rows = await service.listMyStudents(teacher);

    expect(rows.map(r => r.camperId).sort()).toEqual([kim.id, lia.id].sort());
    for (const row of rows) {
      expect(row.classId).toBe(roboticsId);
      expect(row.className).toBe(robotics.name);
      expect(Object.keys(row).sort()).toEqual(STUDENT_KEYS.sort());
    }
  });

  it('lists a camper once even when the class has several meetings, each returning the whole series enrolments', async () => {
    const { camp, teacher, kim, lia, service } = await build();
    const store = camp.repos.classes as InMemoryClassRepository;
    const listOnce = store.listEnrolments.bind(store);
    // The database returns the series' enrolments for every meeting asked about; the teacher's scope asks about each meeting.
    store.listEnrolments = async (...args) => [...(await listOnce(...args)), ...(await listOnce(...args))];
    const rows = await service.listMyStudents(teacher);

    expect(rows.map(r => r.camperId).sort()).toEqual([kim.id, lia.id].sort());
  });

  it('never returns a camper of another class, a camper in no class, or a waitlisted place', async () => {
    const { teacher, mo, ned, service } = await build();
    const ids = (await service.listMyStudents(teacher)).map(r => r.camperId);
    expect(ids).not.toContain(mo.id);
    expect(ids).not.toContain(ned.id);
  });

  it('refuses a teacher without the check-in option (403), so no student is read', async () => {
    const { plainTeacher, service } = await build();
    expect((await thrown(() => service.listMyStudents(plainTeacher))).statusCode).toBe(403);
  });

  it('refuses a teacher reading the roster of a class it is not assigned to (403)', async () => {
    const { teacher, paintingId, service } = await build();
    expect((await thrown(() => service.listEnrolments(teacher, paintingId))).statusCode).toBe(403);
  });

  it('a person who is not a teacher gets an empty list, not the camp', async () => {
    const { staff, service } = await build();
    expect(await service.listMyStudents(staff)).toEqual([]);
  });
});
