import { describe, expect, it } from 'vitest';
import { createClassService } from '../../classes/ClassService';
import { instructorScopeOf } from '../../classes/instructorScope';
import type { InMemoryClassRepository } from '../../classes/InMemoryClassRepository';
import { robotics, JULY_SESSION } from '../../classes/__tests__/fixtures';
import { createCamp, linkTeacher, type Camp } from './support';

/*
 * The instructor access window (docs/ROLES.md): an assignment counts only on a day inside the instructor's own dates for the class,
 * and on a day the class runs. The camp starts on Saturday 2027-07-10, and Robotics runs on that Saturday only (its series is one
 * day), so the window decides. Admins, staff and owners are not limited by it.
 */

async function build() {
  const camp: Camp = await createCamp('UTC', '2027-07-10T09:00:00Z');
  const admin = camp.actor('admin');
  const teacher = camp.actor('teacher');
  const classes = createClassService({
    repo: camp.repos.classes,
    timezoneOf: () => Promise.resolve('UTC'),
    clock: camp.clock,
  });
  const session = await classes.createSession(admin, JULY_SESSION);
  if (!session.ok) {
    throw new Error('session');
  }
  await classes.publishSession(admin, session.value.id);
  const teacherPersonId = await linkTeacher(camp, teacher.userId);
  const added = await classes.addClass(admin, session.value.id, {
    ...robotics,
    startsAt: '2027-07-10T09:00:00Z',
    endsAt: '2027-07-10T12:00:00Z',
    instructorIds: [teacherPersonId],
  });
  if (!added.ok) {
    throw new Error(added.failure.message);
  }
  const store = camp.repos.classes as InMemoryClassRepository;
  const setWindow = (startsOn: string | null, endsOn: string | null) =>
    store.seedAssignmentWindow(added.value.id, teacherPersonId, { startsOn, endsOn });

  return { camp, admin, teacher, classes, classId: added.value.id, setWindow };
}

const SATURDAY = '2027-07-10';
const SUNDAY = '2027-07-11';

describe('instructor access window', () => {
  it('an assignment with no dates counts on a day the class runs', async () => {
    const { camp, teacher, classId } = await build();
    const scope = await instructorScopeOf(camp.repos.classes, teacher, SATURDAY);
    expect([...(scope?.classIds ?? [])]).toEqual([classId]);
  });

  it('an assignment that starts after today does not count', async () => {
    const { camp, teacher, setWindow } = await build();
    setWindow('2027-07-12', null);
    const scope = await instructorScopeOf(camp.repos.classes, teacher, SATURDAY);
    expect([...(scope?.classIds ?? [])]).toEqual([]);
  });

  it('an assignment that ended before today does not count, and the teacher sees no session', async () => {
    const { camp, teacher, classes, setWindow } = await build();
    setWindow(null, '2027-07-09');
    const scope = await instructorScopeOf(camp.repos.classes, teacher, SATURDAY);
    expect([...(scope?.classIds ?? [])]).toEqual([]);
    const sessions = await classes.listSessions(teacher);
    expect(sessions.ok && sessions.value).toEqual([]);
  });

  it('an assignment whose window holds today counts again', async () => {
    const { camp, teacher, classId, setWindow } = await build();
    setWindow('2027-07-01', '2027-07-31');
    const scope = await instructorScopeOf(camp.repos.classes, teacher, SATURDAY);
    expect([...(scope?.classIds ?? [])]).toEqual([classId]);
  });

  it('a day the class does not run is not in the scope, even inside the dates', async () => {
    const { camp, teacher, setWindow } = await build();
    setWindow('2027-07-01', '2027-07-31');
    const scope = await instructorScopeOf(camp.repos.classes, teacher, SUNDAY);
    expect([...(scope?.classIds ?? [])]).toEqual([]);
  });

  it('admins, staff and owners are not limited by the window: their scope is null and their lists are unchanged', async () => {
    const { camp, admin, classes, setWindow } = await build();
    setWindow('2027-07-12', '2027-07-13');
    for (const role of ['admin', 'staff', 'owner'] as const) {
      expect(await instructorScopeOf(camp.repos.classes, camp.actor(role), SATURDAY)).toBeNull();
    }
    const sessions = await classes.listSessions(admin);
    expect(sessions.ok && sessions.value.length).toBe(1);
  });
});
