import type { ClockFormat, Membership, User } from '@buxa/contracts';
import type { Actor, MemberOption } from '@buxa/domain';
import type { Identity } from '../shared/auth/identity';

/** Raised when a different identity already owns this email address. */
export class EmailInUseError extends Error {
  readonly kind = 'email-in-use';
  constructor() {
    super('This email address is already linked to a different account');
    this.name = 'EmailInUseError';
  }
}

/** True for an EmailInUseError from any copy of this module (see isHttpError for why not `instanceof`). */
export const isEmailInUse = (error: unknown): error is EmailInUseError =>
  error instanceof Error && 'kind' in error && error.kind === 'email-in-use';

/** Raised when a rename finds no roster person (people row) linked to the member in this camp, so there is no camp name to change. */
export class MemberHasNoPersonError extends Error {
  readonly kind = 'member-has-no-person';
  constructor() {
    super('This member has no person on the camp roster, so there is no camp name to change.');
    this.name = 'MemberHasNoPersonError';
  }
}

/** True for a MemberHasNoPersonError from any copy of this module (see isHttpError for why not `instanceof`). */
export const isMemberHasNoPerson = (error: unknown): error is MemberHasNoPersonError =>
  error instanceof Error && 'kind' in error && error.kind === 'member-has-no-person';

export interface UserRepository {
  /** Finds our user for a verified identity, creating it on first sign-in. Linked by the provider's id, never by email. */
  upsertFromIdentity(identity: Identity): Promise<User>;
  /** Every organisation the user belongs to, with their role in each. */
  membershipsOf(userId: string): Promise<Membership[]>;
  /** The archived organisations the user belongs to, read-only. Used to open an archived camp; never to write to it. */
  archivedMembershipsOf(userId: string): Promise<Membership[]>;
  /** The names of the camps where this person's access has ended, newest first. Only for telling them at sign-in; never to open a camp. */
  endedMembershipsOf(userId: string): Promise<string[]>;
  /** Saves the person's own first and last name; the full name is rebuilt from them. The caller passes only the signed-in person's id. Sign-in never overwrites a saved name. */
  updateName(userId: string, name: { firstName: string; lastName: string | null }): Promise<User>;
  /** Saves the person's own 12-hour or 24-hour clock. The caller passes only the signed-in person's id. */
  setClockFormat(userId: string, clockFormat: ClockFormat): Promise<User>;
  /** The role `userId` holds in the camp, or null if they are not in it. Read inside that camp's row-level security. */
  roleIn(userId: string, orgId: string, memberId: string): Promise<Membership['role'] | null>;
  /**
   * Renames a member in this camp only: the roster name on the camp's person linked to the member (people.given_name and
   * family_name). The login's own name (users) is never written, so no other camp changes. Audits it in the same transaction.
   * Refuses (null) anyone not in the camp, and writes no audit row then. Throws MemberHasNoPersonError when the member has no
   * person here. The returned name is the new roster name. The caller checks the rank.
   */
  renameMember(actor: Actor, userId: string, name: string): Promise<Pick<User, 'id' | 'email' | 'name'> | null>;
  /** The options that are on for `userId` in the camp (read inside that camp's row-level security). */
  memberOptionsOf(viewerId: string, orgId: string, memberId: string): Promise<MemberOption[]>;
  /** Every option that is on, for each person in the camp. Read inside that camp's row-level security. */
  memberOptionsIn(viewerId: string, orgId: string): Promise<{ userId: string; option: MemberOption }[]>;
  /** Whether the person linked to `memberId` in the camp holds the instructor role (read inside that camp's row-level security). */
  isInstructorIn(viewerId: string, orgId: string, memberId: string): Promise<boolean>;
  /**
   * Turns one option on or off for a teacher of the camp, and audits it in the same transaction. The database refuses anyone
   * who is not a teacher there. The caller checks members:set_options and the target first.
   */
  setMemberOption(actor: Actor, userId: string, option: MemberOption, enabled: boolean): Promise<void>;
}
