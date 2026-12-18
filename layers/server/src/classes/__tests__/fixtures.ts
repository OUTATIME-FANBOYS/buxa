import type { Actor, Role } from '@buxa/domain';
import type { ClassInput, EnrolInput, NewSessionInput } from '@buxa/contracts';
import { createClassService } from '../ClassService';
import { InMemoryClassRepository } from '../InMemoryClassRepository';
import { settle } from '@buxa/domain';

export const ORG = '11111111-1111-4111-8111-111111111111';
export const USER = 'user-admin';
export const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
export const CAMP_TZ = 'Australia/Sydney';

export const CAMPER_ADA = '00000000-0000-4000-8000-0000000000a1';
export const CAMPER_BEN = '00000000-0000-4000-8000-0000000000b2';
export const CAMPER_CY = '00000000-0000-4000-8000-0000000000c3';

/** An actor for a test role. `teacher` is an instructor in the instructor view: viewer access with the instructor flag (migration 0069). */
export const as = (role: Role | 'teacher', orgId = ORG, userId = `user-${role}`): Actor =>
  role === 'teacher' ? { userId, orgId, role: 'viewer', instructor: true } : { userId, orgId, role };

/** A session (the parent): a date range that covers July 2027 in Sydney. */
export const JULY_SESSION: NewSessionInput = {
  name: 'Summer camp',
  description: 'Two weeks in July.',
  startsOn: '2027-07-01',
  endsOn: '2027-07-31',
};

/** A class's own fields, without its time range. Times are added per test (see `monday9to12`). */
export const robotics = {
  name: 'Robotics',
  ageRange: { minAge: 8, maxAge: 12 },
  capacity: 2,
  location: 'Lab 1',
  instructorIds: [],
};
export const painting = {
  name: 'Painting',
  ageRange: { minAge: 6, maxAge: 14 },
  capacity: 10,
  location: 'Art room',
  instructorIds: [],
};

/** Monday 5 July 2027, 09:00-12:00 in Sydney (UTC+10 in July). */
export const monday9to12 = {
  startsAt: '2027-07-05T09:00:00+10:00',
  endsAt: '2027-07-05T12:00:00+10:00',
};
/** Overlaps Monday 9-12 by two hours. */
export const monday11to13 = {
  startsAt: '2027-07-05T11:00:00+10:00',
  endsAt: '2027-07-05T13:00:00+10:00',
  location: 'Art room',
};

/** A class input: a class's fields with its time range. */
export const classAt = (
  cls: Omit<ClassInput, 'startsAt' | 'endsAt'>,
  times: { startsAt: string; endsAt: string },
): ClassInput => ({
  ...cls,
  ...times,
});

export function setup() {
  const repo = new InMemoryClassRepository(() => new Date('2027-07-01T00:00:00Z'));
  const service = createClassService({ repo, timezoneOf: () => settle(() => CAMP_TZ) });
  repo.seedCamper(ORG, CAMPER_ADA, 'Ada Lovelace', '2016-03-01'); // 11 in July 2027
  repo.seedCamper(ORG, CAMPER_BEN, 'Ben Carter', '2016-03-01');
  repo.seedCamper(ORG, CAMPER_CY, 'Cy Dunn', '2016-03-01');

  return { repo, service };
}

let classWithSessionCount = 0;

/**
 * Creates a session (July) and one class under it, as an admin. `sessionId` and `classId` are both returned; the class is the
 * unit an enrolment is made into, so tests enrol with `classId`.
 */
export async function classWithSession(
  service: ReturnType<typeof createClassService>,
  cls: Omit<ClassInput, 'startsAt' | 'endsAt'> = robotics,
  times: { startsAt: string; endsAt: string; location?: string; instructorIds?: string[] } = monday9to12,
) {
  // A test may make several of these in one camp, and session names are unique in a camp (migration 0052), so each is numbered.
  classWithSessionCount += 1;
  const session = await service.createSession(as('admin'), {
    ...JULY_SESSION,
    name: `${JULY_SESSION.name} ${classWithSessionCount}`,
  });
  if (!session.ok) {
    throw new Error(session.failure.message);
  }
  // A new session is a draft and takes no enrolments. These helpers are for tests that enrol, so the session goes live.
  const live = await service.publishSession(as('admin'), session.value.id);
  if (!live.ok) {
    throw new Error(live.failure.message);
  }
  const added = await service.addClass(as('admin'), session.value.id, {
    ...cls,
    ...times,
    location: times.location ?? cls.location,
    instructorIds: times.instructorIds ?? cls.instructorIds,
  });
  if (!added.ok) {
    throw new Error(added.failure.message);
  }

  return { sessionId: session.value.id, classId: added.value.id };
}

/**
 * Test helper: the camper bought the session first (a live session membership), then the enrolment is made. The membership rule
 * refuses an enrolment without one, so each test that is about something else states the purchase here. The refusal itself is
 * tested without this helper.
 */
export function enrolAsMember(
  seed: { seedMembershipInClass(personId: string, classId: string): void },
  classes: { enrol(actor: Actor, input: EnrolInput): ReturnType<ReturnType<typeof createClassService>['enrol']> },
  actor: Actor,
  input: EnrolInput,
) {
  seed.seedMembershipInClass(input.camperId, input.classId);

  return classes.enrol(actor, input);
}
