import { withOrg } from '@buxa/db';
import { isUuid, type Actor } from '@buxa/domain';
import type { EnrolInput } from '@buxa/contracts';
import type { ClassRepository, EnrolmentRule } from '../ClassRepository';
import type { ClassService } from '../ClassService';

/**
 * Database test helper: the camper bought the session the class belongs to (a live membership row), then the enrolment is made.
 * The membership rule refuses an enrolment without one, so the tests that are about seats, holds or waitlists state the purchase
 * here. The refusal itself is tested in the domain and service tests.
 */
export async function enrolAsBuyer(
  pool: Parameters<typeof withOrg>[0],
  repo: ClassRepository,
  actor: Actor,
  request: Parameters<ClassRepository['enrol']>[1],
  rule: EnrolmentRule,
): ReturnType<ClassRepository['enrol']> {
  await buyTheSession(pool, actor, request);

  return repo.enrol(actor, request, rule);
}

/** The same, through the class service (the write path the screens use). */
export async function enrolAsBuyerService(
  pool: Parameters<typeof withOrg>[0],
  service: Pick<ClassService, 'enrol'>,
  actor: Actor,
  input: EnrolInput,
): ReturnType<ClassService['enrol']> {
  await buyTheSession(pool, actor, input);

  return service.enrol(actor, input);
}

/** Writes the camper's membership for the class's session, as a purchase does. */
export async function buyTheSession(
  pool: Parameters<typeof withOrg>[0],
  actor: Actor,
  request: { classId: string; camperId: string },
): Promise<void> {
  // An id that is not a uuid names nothing in the camp: the enrolment refuses it, so there is no purchase to write.
  if (!isUuid(request.classId) || !isUuid(request.camperId)) {
    return;
  }
  await withOrg(pool, actor.userId, actor.orgId, db =>
    db.query(
      `INSERT INTO memberships (org_id, person_id, session_id, plan, starts_on, ends_on)
       SELECT cm.org_id, $2, cm.session_id, 'Test season', '2027-01-01', '2027-12-31'
         FROM class_meetings cm
        WHERE cm.id = $1 AND cm.org_id = $3
          AND EXISTS (SELECT 1 FROM people p WHERE p.id = $2 AND p.org_id = cm.org_id)`,
      [request.classId, request.camperId, actor.orgId],
    ),
  );
}
