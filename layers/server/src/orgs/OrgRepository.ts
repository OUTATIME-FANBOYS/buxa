import type { CreatedOrg, Member, NewOrgInput, Org, OrgPatchInput, OrgSummary } from '@buxa/contracts';
import type { Actor, Role } from '@buxa/domain';

/** Raised when another organisation already uses the requested address. */
export class SlugTakenError extends Error {
  readonly kind = 'slug-taken';
  constructor() {
    super('That address is already taken');
    this.name = 'SlugTakenError';
  }
}

/** True for a SlugTakenError from any copy of this module (see isHttpError for why not `instanceof`). */
export const isSlugTaken = (error: unknown): error is SlugTakenError =>
  error instanceof Error && 'kind' in error && error.kind === 'slug-taken';
/** Raised when an organisation is not visible to the caller (it does not exist, or row-level security hides it). */
export class OrgNotFoundError extends Error {
  readonly kind = 'org-not-found';
  constructor() {
    super('Organisation not found');
    this.name = 'OrgNotFoundError';
  }
}

/** True for an OrgNotFoundError from any copy of this module (see isHttpError for why not `instanceof`). */
export const isOrgNotFound = (error: unknown): error is OrgNotFoundError =>
  error instanceof Error && 'kind' in error && error.kind === 'org-not-found';

/**
 * Everything the API needs to know about organisations. Callers decide *whether* something may happen
 * (permissions, in @buxa/domain); implementations decide *how* it is stored.
 */
export interface OrgRepository {
  /** Creates the organisation, makes `ownerId` its owner and records the audit entry, atomically. */
  createWithOwner(input: NewOrgInput, ownerId: string): Promise<CreatedOrg>;
  get(userId: string, orgId: string): Promise<Org>;
  rename(actor: Actor, input: OrgPatchInput): Promise<OrgSummary>;
  /**
   * Sets the camp's IANA zone and records `camp.timezone_change` with the old and new zone, atomically. Stored times are not touched.
   * Setting the zone it already has changes nothing and records nothing. The caller has checked org:update and the zone.
   */
  setTimeZone(actor: Actor, timezone: string): Promise<void>;
  /** Sets the camp's seat hold length (null for the default) and records the audit entry, atomically. The caller has checked org:update. */
  setHoldMinutes(actor: Actor, minutes: number | null): Promise<void>;
  listMembers(userId: string, orgId: string): Promise<Member[]>;
  /** The names of these members of the camp, without reading everyone else. An id that is no member is left out. */
  memberNames(userId: string, orgId: string, memberIds: readonly string[]): Promise<{ id: string; name: string }[]>;
  /** Sets a member's role and records the audit entry, atomically. The caller has checked members:change_role. */
  changeMemberRole(actor: Actor, userId: string, role: Role): Promise<void>;
  /** Takes the person out of the camp. The row stays (history points at it) but grants nothing. Audited as member.remove. */
  removeMember(actor: Actor, userId: string): Promise<void>;
  /** Sets (an ISO instant) or clears (null) a member's team access expiry, and records the audit entry, atomically. */
  setMemberExpiry(actor: Actor, userId: string, expiresAt: string | null): Promise<void>;
  /** Sets the camp's archive time and records the audit entry, atomically. Refuses a camp that is already archived. */
  archive(actor: Actor): Promise<{ archivedAt: string }>;
  /** Clears the archive time and records the audit entry, atomically. Refuses a camp that is not archived. */
  unarchive(actor: Actor): Promise<void>;
  /** Deletes the camp and everything in it. The caller has checked the owner role and the exact name. */
  deleteCamp(actor: Actor, confirmName: string): Promise<void>;
  /** The archived camps `userId` belongs to, with their role there (the role decides who may delete). */
  archivedCampsOf(userId: string): Promise<ArchivedCampRecord[]>;
}

export interface ArchivedCampRecord {
  id: string;
  name: string;
  archivedAt: string;
  role: Role;
}
