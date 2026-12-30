import type { Actor, CampRole, LocalDate } from '@buxa/domain';

/** An emergency contact that is set. A person has either one of these or none (`null`). */
export interface EmergencyContactRecord {
  name: string;
  phone: string;
  relationship: string | null;
}

/** Dates are `YYYY-MM-DD` strings and instants are ISO strings in every record, in every adapter (Postgres must not return Date objects). */
export interface PersonRecord {
  id: string;
  givenName: string;
  familyName: string;
  dateOfBirth: LocalDate | null;
  email: string | null;
  phone: string | null;
  roles: CampRole[];
  emergencyContact: EmergencyContactRecord | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface NewPersonRecord {
  givenName: string;
  familyName: string;
  dateOfBirth: LocalDate | null;
  email: string | null;
  phone: string | null;
  roles: CampRole[];
  emergencyContact: EmergencyContactRecord | null;
}

/** Only the fields present change. `roles`, when present, replaces the whole set. */
export type PersonPatchRecord = Partial<NewPersonRecord>;

export interface HouseholdMemberRecord {
  personId: string;
  relationship: string;
  isGuardian: boolean;
  canPickup: boolean;
}
export interface HouseholdRecord {
  id: string;
  name: string;
  members: HouseholdMemberRecord[];
}
export interface HouseholdLinkRecord {
  householdId: string;
  personId: string;
  relationship: string;
  isGuardian: boolean;
  canPickup: boolean;
}

export interface PersonFilter {
  role?: CampRole;
  includeArchived?: boolean;
}

/**
 * The people list's filter, applied before the count and before the page. `term` is matched as `search` matches it (every word
 * in the joined names); an empty term matches everyone. `ids`, when present, keeps only those people (a teacher's campers).
 */
export interface PersonPageFilter {
  term: string;
  role?: CampRole;
  includeArchived?: boolean;
  ids?: readonly string[];
}

/**
 * Joins a new person to a household in the same transaction as the person insert. Either an existing household (`householdId`)
 * or a new one named `newHouseholdName`, which is created in that transaction too, so a refused person leaves no empty household.
 */
export type PersonHouseholdLink = {
  relationship: string;
  isGuardian: boolean;
  canPickup: boolean;
} & ({ householdId: string; newHouseholdName?: undefined } | { householdId?: undefined; newHouseholdName: string });

export class PersonNotFoundError extends Error {
  readonly kind = 'person-not-found';
  constructor() {
    super('Person not found');
    this.name = 'PersonNotFoundError';
  }
}
export const isPersonNotFound = (e: unknown): e is PersonNotFoundError =>
  e instanceof Error && 'kind' in e && e.kind === 'person-not-found';

export class HouseholdNotFoundError extends Error {
  readonly kind = 'household-not-found';
  constructor() {
    super('Household not found');
    this.name = 'HouseholdNotFoundError';
  }
}
export const isHouseholdNotFound = (e: unknown): e is HouseholdNotFoundError =>
  e instanceof Error && 'kind' in e && e.kind === 'household-not-found';

/**
 * Storage for people and households. Callers decide whether something may happen (permissions, rules in @buxa/domain); implementations
 * persist it and write the audit entry in the same transaction. Reads take the organisation id; every method is scoped to it
 * (Postgres through withOrg and row-level security). An id from another organisation behaves as if it does not exist.
 * Contract tests in `server/people/__tests__/peopleRepository.contract.ts` run against every adapter.
 */
/** Camp totals over people who are not archived. `membership` counts each person once, by the status personAccess gives. */
export interface Headcount {
  people: number;
  /** People holding any of the roles asked for. */
  staff: number;
  membership: { valid: number; notStarted: number; expired: number; none: number };
}

export interface PeopleRepository {
  /** Counts in one read, without loading the people. `today` is the camp's day. */
  headcount(userId: string, orgId: string, today: LocalDate, staffRoles: readonly CampRole[]): Promise<Headcount>;
  /** Audits `person.create`, and `household.create` / `household.update` when it joins a household (same transaction). */
  create(actor: Actor, input: NewPersonRecord, household?: PersonHouseholdLink): Promise<PersonRecord>;
  /** Audits `person.update`. Throws PersonNotFoundError. */
  update(actor: Actor, id: string, patch: PersonPatchRecord): Promise<PersonRecord>;
  /** Replaces the emergency contact (null clears it). Audits `person.emergency_contact.update` with no personal data. Throws PersonNotFoundError. */
  setEmergencyContact(actor: Actor, id: string, contact: EmergencyContactRecord | null): Promise<PersonRecord>;
  /** Sets `archivedAt` (idempotent). Audits `person.archive`. Throws PersonNotFoundError. */
  archive(actor: Actor, id: string, at: string): Promise<PersonRecord>;
  /** Deletes the person; the linked rows (memberships, enrolments, check-ins, badges, household links) go with it. Owner only. Audits `person.delete`. Throws PersonNotFoundError. */
  erase(actor: Actor, id: string): Promise<void>;
  get(userId: string, orgId: string, id: string): Promise<PersonRecord | null>;
  /** Whether the person can sign in: a camp login or a family (guardian) login. */
  hasLogin(userId: string, orgId: string, id: string): Promise<boolean>;
  /**
   * The camp's people whose email is this one (case-insensitive), archived people left out. A signed-in person finds their own
   * record this way: there is no link from a user to a person, so the email is the link (see the badge rules in CredentialService).
   */
  byEmail(userId: string, orgId: string, email: string): Promise<PersonRecord[]>;
  getMany(userId: string, orgId: string, ids: readonly string[]): Promise<PersonRecord[]>;
  /** Ordered by family name, then given name. Archived people only with `includeArchived`. */
  list(userId: string, orgId: string, filter: PersonFilter): Promise<PersonRecord[]>;
  /** Case- and accent-insensitive (rule 6 in the spec; `matchesName` in @buxa/domain is the reference). Hides archived people. At most `limit`. */
  search(userId: string, orgId: string, query: string, limit: number): Promise<PersonRecord[]>;
  /** How many people match the filter, across every page. */
  countPeople(userId: string, orgId: string, filter: PersonPageFilter): Promise<number>;
  /** One page of the matches, in list order (the same order as `list`). The caller has already clamped `offset` and `limit`. */
  listPeoplePage(
    userId: string,
    orgId: string,
    filter: PersonPageFilter,
    window: { offset: number; limit: number },
  ): Promise<PersonRecord[]>;

  /** Audits `household.create`. */
  createHousehold(actor: Actor, name: string): Promise<HouseholdRecord>;
  getHousehold(userId: string, orgId: string, id: string): Promise<HouseholdRecord | null>;
  /** Every household in the organisation, ordered by name then id. */
  listHouseholds(userId: string, orgId: string): Promise<HouseholdRecord[]>;
  /** Every household the person belongs to. */
  householdsOf(userId: string, orgId: string, personId: string): Promise<HouseholdRecord[]>;
  /** Every household any of these people belongs to, ordered by name then id. One query however many people. */
  householdsWith(userId: string, orgId: string, personIds: readonly string[]): Promise<HouseholdRecord[]>;
  /** Adds or replaces the link. Audits `household.update`. Throws PersonNotFoundError or HouseholdNotFoundError. */
  link(actor: Actor, link: HouseholdLinkRecord): Promise<HouseholdRecord>;
  /** Audits `household.update`. */
  unlink(actor: Actor, householdId: string, personId: string): Promise<HouseholdRecord>;
}
