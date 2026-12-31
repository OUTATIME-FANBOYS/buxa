import { badRequest, conflict, forbidden, notFound } from './http/errors';
import { isBadgeConflict } from '../credentials/CredentialRepository';
import { isMembershipNotFound } from '../memberships/MembershipRepository';
import { isHouseholdNotFound, isPersonNotFound } from '../people/PeopleRepository';
import { isOrgNotFound } from '../orgs/OrgRepository';

/**
 * Storage errors that mean "not in this camp" become a 404 the client can show, and a lost write race becomes a 409. Values the
 * database refuses (a check constraint, a value too long or of the wrong type) become a 400 with a generic message: the database's
 * own text names constraints and columns, so it is never shown. Anything else is left alone and becomes a 500.
 */
export function translateRepositoryError(error: unknown): unknown {
  if (isBadgeConflict(error)) {
    return conflict(error.message);
  }
  if (isPersonNotFound(error)) {
    return notFound('Person not found');
  }
  if (isHouseholdNotFound(error)) {
    return notFound('Household not found');
  }
  if (isMembershipNotFound(error)) {
    return notFound('Membership not found');
  }
  if (isOrgNotFound(error)) {
    return notFound('Camp not found');
  }
  if (isFamilyAccessRefusal(error)) {
    return forbidden('Only an admin or the owner can make this change to a family.');
  }
  if (isUniqueViolationOf(error, 'people_org_email_key')) {
    return conflict('Someone in this camp already has that email address.');
  }
  if (isRejectedValue(error)) {
    return badRequest('One of the details is not allowed. Check the form and try again.');
  }

  return error;
}

/** The database's refusal to create or widen a guardian's view (migration 0011). */
const isFamilyAccessRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'constraint' in error &&
  error.constraint === 'family_access_needs_admin';

/** A unique violation (23505) of the named index. */
const isUniqueViolationOf = (error: unknown, constraint: string): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === '23505' &&
  'constraint' in error &&
  error.constraint === constraint;

/** Postgres codes for a value the database refuses: 23514 check violation, 22001 too long, 22003 out of range, 22007 bad date, 22P02 bad text. */
const REJECTED_VALUE_CODES = new Set(['23514', '22001', '22003', '22007', '22P02']);
const isRejectedValue = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && REJECTED_VALUE_CODES.has(String(error.code));

/** Runs a repository call and translates its expected errors. */
export async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw translateRepositoryError(error);
  }
}
