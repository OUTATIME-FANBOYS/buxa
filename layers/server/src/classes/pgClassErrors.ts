import {
  AlreadyEnrolledError,
  CapacityBelowEnrolledError,
  ClassHasEnrolmentsError,
  ClassNotFoundError,
  SessionFullError,
  SessionHasClassesError,
  SessionHasEnrolmentsError,
  SessionNameTakenError,
  RecurrenceRefusedError,
  SessionNotDraftError,
  SessionNotFoundError,
} from './errors';

/*
 * Driver errors never leave the adapter. The capacity trigger raises a named check violation when a
 * session is full, and the class write functions name their errors. These are the database errors that mean a business
 * refusal, so they are the ones translated here.
 */

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const EXCLUSION_VIOLATION = '23P01';
/** The exclusion constraint: two active days overlap in one location. Reached only by a race the lock did not cover. */
const LOCATION_CONSTRAINT = 'class_meetings_location_overlap';
const LOCATION_RACE_MESSAGE =
  'Two classes in the same location cannot overlap. Choose other times, days or a location; nothing was saved.';
const SESSION_NAME_CONSTRAINT = 'sessions_org_name_normal_key';
export const CAPACITY_CONSTRAINT = 'enrolments_capacity';
/**
 * The camp-size floor triggers. The triggers were renamed, but the functions still raise these names: a series' class
 * rows (`classes`) raise the first, and the session meetings raise the second. Both mean the same refusal.
 */
const CAPACITY_FLOOR_CONSTRAINTS = ['class_series_capacity_floor', 'sessions_capacity_floor'] as const;

/** Raised by the instructor overlap triggers. Its message already names the other class and its times. */
const INSTRUCTOR_CONSTRAINT = 'instructor_overlap';

/** True for a Postgres error with this SQLSTATE and, when given, this constraint name. Anything else (including non-errors) is false. */
function isPgError(error: unknown, code: string, constraint: string | null): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  if (!('code' in error) || error.code !== code) {
    return false;
  }

  return constraint === null || ('constraint' in error && error.constraint === constraint);
}

/**
 * Turns the errors of a class write into domain errors: a camp size below the places taken (the capacity floor trigger), a delete
 * refused because of enrolments (buxa_delete_class), and a class that is not in the camp (P0002 from the functions).
 * Any other error is returned unchanged.
 */
export function translateClassWriteError(error: unknown): unknown {
  if (CAPACITY_FLOOR_CONSTRAINTS.some(constraint => isPgError(error, CHECK_VIOLATION, constraint))) {
    return new CapacityBelowEnrolledError();
  }
  if (isPgError(error, FOREIGN_KEY_VIOLATION, 'sessions_has_enrolments')) {
    return new ClassHasEnrolmentsError();
  }
  if (isPgError(error, 'P0002', null)) {
    return new ClassNotFoundError();
  }
  if (isPgError(error, EXCLUSION_VIOLATION, LOCATION_CONSTRAINT)) {
    return new RecurrenceRefusedError('class_clash', LOCATION_RACE_MESSAGE);
  }
  if (isPgError(error, EXCLUSION_VIOLATION, INSTRUCTOR_CONSTRAINT) && error instanceof Error) {
    return new RecurrenceRefusedError('class_clash', error.message);
  }

  return error;
}

/** Turns the duplicate-place error of an enrolment (one active enrolment per child per series) into AlreadyEnrolledError. */
export function translateEnrolmentWriteError(error: unknown): unknown {
  if (isPgError(error, UNIQUE_VIOLATION, 'enrolments_one_active_series_idx')) {
    return new AlreadyEnrolledError();
  }

  return error;
}

/** Turns the errors of a session delete into domain errors: a session that holds classes, or one not in the camp. */
export function translateSessionDeleteError(error: unknown): unknown {
  if (isPgError(error, FOREIGN_KEY_VIOLATION, 'classes_has_classes')) {
    return new SessionHasClassesError();
  }
  if (isPgError(error, FOREIGN_KEY_VIOLATION, 'session_not_draft')) {
    return new SessionNotDraftError('live');
  }
  if (isPgError(error, FOREIGN_KEY_VIOLATION, 'session_has_enrolments')) {
    return new SessionHasEnrolmentsError();
  }
  if (isPgError(error, 'P0002', null)) {
    return new SessionNotFoundError();
  }

  return translateClassWriteError(error);
}

/** Turns the unique index on session names into SessionNameTakenError for the name that was written. */
export function translateSessionNameError(error: unknown, sessionName: string): unknown {
  return isPgError(error, UNIQUE_VIOLATION, SESSION_NAME_CONSTRAINT) ? new SessionNameTakenError(sessionName) : error;
}

/** Turns the capacity trigger's error into a SessionFullError for `capacity`. Any other error is returned unchanged. */
export function translateCapacityError(error: unknown, capacity: number): unknown {
  return isPgError(error, CHECK_VIOLATION, CAPACITY_CONSTRAINT)
    ? new SessionFullError({ kind: 'refuse', reason: 'session_full', capacity })
    : error;
}
